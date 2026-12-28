import Link from 'next/link';
import { Compass } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="vc-panel w-full max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary">
          <Compass className="h-7 w-7" />
        </div>
        <p className="font-display text-5xl font-extrabold tracking-tight text-fg">404</p>
        <h1 className="mt-2 font-display text-xl font-extrabold text-fg">Page not found</h1>
        <p className="mt-2 text-sm text-muted">The page you are looking for doesn&apos;t exist or has moved to another part of the workspace.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link href="/dashboard" className="inline-flex h-[42px] items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-white hover:bg-primary-hover">
            Back to dashboard
          </Link>
          <Link href="/login" className="inline-flex h-[42px] items-center justify-center rounded-[10px] border border-border-strong px-5 text-sm font-semibold text-fg hover:bg-surface-2">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
