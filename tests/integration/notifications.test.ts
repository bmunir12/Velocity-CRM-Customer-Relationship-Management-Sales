import { describe, it, expect, beforeEach } from 'vitest';
import { addMember, cookieFor, createTestOrg, dataOf, invoke, resetTestDatabase, type TestOrg, type TestUser } from '../helpers/db';
import { prisma } from '@/lib/prisma';
import { GET as listNotifications } from '@/app/api/v1/notifications/route';
import { PATCH as patchNotification, DELETE as deleteNotification } from '@/app/api/v1/notifications/[id]/route';
import { POST as readAllNotifications } from '@/app/api/v1/notifications/read-all/route';

describe('notifications', () => {
  let org: TestOrg;
  let otherOrg: TestOrg;
  let rep: TestUser;
  let colleague: TestUser;
  let outsider: TestUser;
  let repCookie: string;
  let colleagueCookie: string;
  let outsiderCookie: string;
  let mine: any[];
  let theirs: any;
  let foreign: any;

  const notify = (organizationId: string, userId: string, data: { title: string; type?: string; body?: string | null; link?: string | null; readAt?: Date | null; createdAt?: Date }) =>
    prisma.notification.create({
      data: {
        organizationId,
        userId,
        type: data.type ?? 'system',
        title: data.title,
        body: data.body ?? null,
        link: data.link ?? null,
        readAt: data.readAt ?? null,
        ...(data.createdAt ? { createdAt: data.createdAt } : {}),
      },
    });

  beforeEach(async () => {
    await resetTestDatabase();
    org = await createTestOrg('Acme', 'acme');
    otherOrg = await createTestOrg('Globex', 'globex');
    rep = await addMember(org.id, 'Sales Representative', org.roleIds, 'rep@acme.test');
    colleague = await addMember(org.id, 'Sales Representative', org.roleIds, 'colleague@acme.test');
    outsider = await addMember(otherOrg.id, 'Organization Owner', otherOrg.roleIds, 'owner@globex.test');
    repCookie = await cookieFor(rep.id, org.id);
    colleagueCookie = await cookieFor(colleague.id, org.id);
    outsiderCookie = await cookieFor(outsider.id, otherOrg.id);

    const base = Date.now() - 60_000;
    mine = [
      await notify(org.id, rep.id, { title: 'Oldest read', readAt: new Date(), createdAt: new Date(base) }),
      await notify(org.id, rep.id, { title: 'Middle unread', body: 'Body text', link: '/leads/abc', type: 'lead_assigned', createdAt: new Date(base + 1000) }),
      await notify(org.id, rep.id, { title: 'Newest unread', createdAt: new Date(base + 2000) }),
    ];
    theirs = await notify(org.id, colleague.id, { title: 'Colleague only' });
    foreign = await notify(otherOrg.id, outsider.id, { title: 'Other tenant' });
    // A second notification for the same user id in a different org must not leak in.
    await notify(otherOrg.id, rep.id, { title: 'Cross-org notification' });
  });

  it('lists only the caller’s notifications in the active organization, newest first', async () => {
    const res = await invoke(listNotifications, 'GET', '/api/v1/notifications', { cookie: repCookie });
    expect(res.status).toBe(200);
    expect(res.body.data.map((n: any) => n.title)).toEqual(['Newest unread', 'Middle unread', 'Oldest read']);
    expect(res.body.meta).toMatchObject({ total: 3, unread: 2, page: 1, totalPages: 1 });
    expect(res.body.data.every((n: any) => n.userId === rep.id && n.organizationId === org.id)).toBe(true);

    const colleagueRes = await invoke(listNotifications, 'GET', '/api/v1/notifications', { cookie: colleagueCookie });
    expect(colleagueRes.body.data.map((n: any) => n.title)).toEqual(['Colleague only']);
    expect(colleagueRes.body.meta.unread).toBe(1);

    const outsiderRes = await invoke(listNotifications, 'GET', '/api/v1/notifications', { cookie: outsiderCookie });
    expect(outsiderRes.body.data.map((n: any) => n.title)).toEqual(['Other tenant']);
    expect(outsiderRes.body.meta.total).toBe(1);
  });

  it('filters unread notifications and paginates', async () => {
    const unread = await invoke(listNotifications, 'GET', '/api/v1/notifications?unread=true', { cookie: repCookie });
    expect(unread.status).toBe(200);
    expect(unread.body.data.map((n: any) => n.title)).toEqual(['Newest unread', 'Middle unread']);
    expect(unread.body.data.every((n: any) => n.readAt === null)).toBe(true);
    expect(unread.body.meta.unread).toBe(2);

    const page1 = await invoke(listNotifications, 'GET', '/api/v1/notifications?page=1&pageSize=2', { cookie: repCookie });
    expect(page1.body.data.map((n: any) => n.title)).toEqual(['Newest unread', 'Middle unread']);
    expect(page1.body.meta).toMatchObject({ total: 3, page: 1, pageSize: 2, totalPages: 2, unread: 2 });

    const page2 = await invoke(listNotifications, 'GET', '/api/v1/notifications?page=2&pageSize=2', { cookie: repCookie });
    expect(page2.body.data.map((n: any) => n.title)).toEqual(['Oldest read']);
    expect(page2.body.meta.page).toBe(2);

    const beyond = await invoke(listNotifications, 'GET', '/api/v1/notifications?page=99&pageSize=2', { cookie: repCookie });
    expect(beyond.body.data).toEqual([]);
  });

  it('marks a single notification as read and is idempotent', async () => {
    const target = mine[1];
    const res = await invoke(patchNotification, 'PATCH', `/api/v1/notifications/${target.id}`, { cookie: repCookie, params: { id: target.id } });
    expect(res.status).toBe(200);
    const updated = dataOf(res);
    expect(updated.id).toBe(target.id);
    expect(updated.readAt).not.toBeNull();

    const firstReadAt = updated.readAt;
    const again = await invoke(patchNotification, 'PATCH', `/api/v1/notifications/${target.id}`, { cookie: repCookie, params: { id: target.id } });
    expect(again.status).toBe(200);
    expect(dataOf(again).readAt).toBe(firstReadAt);

    const list = await invoke(listNotifications, 'GET', '/api/v1/notifications?unread=true', { cookie: repCookie });
    expect(list.body.data.map((n: any) => n.title)).toEqual(['Newest unread']);
    expect(list.body.meta.unread).toBe(1);
  });

  it('never lets a user mark or delete another user’s or another tenant’s notification', async () => {
    for (const [label, id] of [['colleague in same org', theirs.id], ['own user id in another org', foreign.id], ['missing', 'does-not-exist']] as const) {
      const patch = await invoke(patchNotification, 'PATCH', `/api/v1/notifications/${id}`, { cookie: repCookie, params: { id } });
      expect(patch.status, label).toBe(404);
      const del = await invoke(deleteNotification, 'DELETE', `/api/v1/notifications/${id}`, { cookie: repCookie, params: { id } });
      expect(del.status, label).toBe(404);
    }
    const colleagueRow = await prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } });
    expect(colleagueRow.readAt).toBeNull();
  });

  it('marks every unread notification as read for the caller only', async () => {
    const res = await invoke(readAllNotifications, 'POST', '/api/v1/notifications/read-all', { cookie: repCookie });
    expect(res.status).toBe(200);
    expect(dataOf(res)).toEqual({ updated: 2 });

    const unreadMine = await prisma.notification.count({ where: { organizationId: org.id, userId: rep.id, readAt: null } });
    expect(unreadMine).toBe(0);
    // Colleague and other tenant notifications are untouched.
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: theirs.id } })).readAt).toBeNull();
    expect((await prisma.notification.findUniqueOrThrow({ where: { id: foreign.id } })).readAt).toBeNull();

    const second = await invoke(readAllNotifications, 'POST', '/api/v1/notifications/read-all', { cookie: repCookie });
    expect(dataOf(second)).toEqual({ updated: 0 });
  });

  it('deletes the caller’s own notification', async () => {
    const target = mine[2];
    const del = await invoke(deleteNotification, 'DELETE', `/api/v1/notifications/${target.id}`, { cookie: repCookie, params: { id: target.id } });
    expect(del.status).toBe(200);
    expect(dataOf(del)).toEqual({ id: target.id, deleted: true });
    expect(await prisma.notification.findUnique({ where: { id: target.id } })).toBeNull();

    const again = await invoke(deleteNotification, 'DELETE', `/api/v1/notifications/${target.id}`, { cookie: repCookie, params: { id: target.id } });
    expect(again.status).toBe(404);

    const list = await invoke(listNotifications, 'GET', '/api/v1/notifications', { cookie: repCookie });
    expect(list.body.meta.total).toBe(2);
  });
});
