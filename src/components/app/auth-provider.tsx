'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiClientError } from '@/lib/client/api';
import type { ThemeMode } from '@/components/theme-provider';

export interface SessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  jobTitle: string | null;
  timezone: string;
  avatarUrl: string | null;
  emailVerifiedAt: string | null;
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  currency: string;
  timezone: string;
  isDemo?: boolean;
  roleName?: string | null;
  roleId?: string | null;
}

export interface MembershipInfo {
  id: string;
  roleId: string;
  roleName: string;
  status: string;
  joinedAt?: string;
}

export interface MeResponse {
  user: SessionUser;
  organization: (OrganizationSummary & Record<string, unknown>) | null;
  membership: MembershipInfo | null;
  permissions: string[];
  organizations: OrganizationSummary[];
  preference: {
    theme: string;
    sidebarCollapsed: boolean;
    accent: string | null;
    density: string;
    dashboardWidgets: string[];
    notificationPrefs: Record<string, { inApp: boolean; email: boolean }>;
    recentSearches: string[];
  };
  unreadNotifications: number;
  email: { configured: boolean; source: string | null; fromEmail: string | null };
}

interface AuthContextValue {
  me: MeResponse | null;
  loading: boolean;
  refreshMe: () => Promise<MeResponse | null>;
  can: (permission: string | string[]) => boolean;
  canAny: (permissions: string[]) => boolean;
  logout: () => Promise<void>;
  switchOrganization: (organizationId: string) => Promise<void>;
  setUnread: (count: number) => void;
  setThemePreference: (theme: ThemeMode) => Promise<void>;
  applyMe: (next: MeResponse) => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [me, setMe] = React.useState<MeResponse | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refreshMe = React.useCallback(async () => {
    try {
      const data = await api<MeResponse>('/auth/me');
      setMe(data);
      return data;
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) setMe(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  // Keep the session warm when the tab regains focus.
  React.useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === 'visible') void refreshMe();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshMe]);

  const can = React.useCallback(
    (permission: string | string[]) => {
      if (!me) return false;
      const list = Array.isArray(permission) ? permission : [permission];
      return list.every((p) => me.permissions.includes(p));
    },
    [me],
  );

  const canAny = React.useCallback(
    (permissions: string[]) => {
      if (!me) return false;
      return permissions.some((p) => me.permissions.includes(p));
    },
    [me],
  );

  const logout = React.useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      /* ignore */
    }
    setMe(null);
    router.replace('/login');
    router.refresh();
  }, [router]);

  const switchOrganization = React.useCallback(
    async (organizationId: string) => {
      await api('/auth/switch-organization', { method: 'POST', body: { organizationId } });
      // Full reload so every client cache reflects the newly selected organization.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = '/dashboard';
    },
    [],
  );

  const setUnread = React.useCallback((count: number) => {
    setMe((prev) => (prev ? { ...prev, unreadNotifications: count } : prev));
  }, []);

  const setThemePreference = React.useCallback(async (theme: ThemeMode) => {
    setMe((prev) => (prev ? { ...prev, preference: { ...prev.preference, theme } } : prev));
    try {
      await api('/preferences', { method: 'PATCH', body: { theme } });
    } catch {
      /* preference persistence is best-effort */
    }
  }, []);

  const applyMe = React.useCallback((next: MeResponse) => setMe(next), []);

  const value = React.useMemo<AuthContextValue>(
    () => ({ me, loading, refreshMe, can, canAny, logout, switchOrganization, setUnread, setThemePreference, applyMe }),
    [me, loading, refreshMe, can, canAny, logout, switchOrganization, setUnread, setThemePreference, applyMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function useMe(): MeResponse {
  const { me } = useAuth();
  if (!me) throw new Error('Not authenticated');
  return me;
}
