'use client';

import * as React from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Building2, LogOut, Zap } from 'lucide-react';
import { AuthProvider, useAuth } from '@/components/app/auth-provider';
import { AppShell } from '@/components/app/app-shell';
import { Button } from '@/components/ui';

function Splash({ label = 'Loading your workspace…' }: { label?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-[18px] bg-gradient-to-br from-[#7657F6] to-[#22D3EE] text-white shadow-[0_16px_40px_-14px_#7657F6]">
        <Zap className="h-7 w-7" fill="currentColor" />
      </div>
      <div>
        <p className="font-display text-lg font-extrabold tracking-tight text-fg">Velocity CRM</p>
        <p className="mt-1 text-[13px] text-muted">{label}</p>
      </div>
      <span className="h-6 w-6 animate-spin rounded-full border-[3px] border-primary/25 border-t-primary" aria-hidden="true" />
    </div>
  );
}

function AppFrame({ children }: { children: React.ReactNode }) {
  const { me, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname() || '/dashboard';
  const [redirecting, setRedirecting] = React.useState(false);

  React.useEffect(() => {
    if (!loading && !me) {
      setRedirecting(true);
      const next = encodeURIComponent(pathname);
      router.replace(next && next !== '%2Fdashboard' ? `/login?next=${next}` : '/login');
    }
  }, [loading, me, pathname, router]);

  if (loading || redirecting || !me) {
    return <Splash label={redirecting ? 'Redirecting to sign in…' : 'Loading your workspace…'} />;
  }

  if (!me.organization || !me.membership) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="vc-panel w-full max-w-md p-7 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <Building2 className="h-7 w-7" />
          </div>
          <h1 className="font-display text-xl font-extrabold text-fg">No workspace yet</h1>
          <p className="mt-2 text-sm text-muted">
            Your account is active, but you are not a member of any organization. Ask a workspace administrator to invite you, or sign out and register a new workspace.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button variant="secondary" onClick={() => void logout()} leftIcon={<LogOut className="h-4 w-4" />}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <AppShell>{children}</AppShell>;
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <AppFrame>{children}</AppFrame>
    </AuthProvider>
  );
}
