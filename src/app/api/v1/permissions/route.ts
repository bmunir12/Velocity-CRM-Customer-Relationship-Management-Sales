import { protectedRoute } from '@/lib/api';
import { PERMISSIONS } from '@/lib/constants';

export const GET = protectedRoute(
  async () => {
    const modules: Array<{ module: string; permissions: Array<{ id: string; action: string; description: string }> }> = [];
    for (const p of PERMISSIONS) {
      let group = modules.find((m) => m.module === p.module);
      if (!group) {
        group = { module: p.module, permissions: [] };
        modules.push(group);
      }
      group.permissions.push({ id: p.id, action: p.action, description: p.description });
    }
    return { permissions: PERMISSIONS, modules };
  },
  { permission: ['roles.view'] },
);
