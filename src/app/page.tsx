import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

/** Entry point: send signed-in visitors to the dashboard, everyone else to sign in. */
export default async function HomePage() {
  const store = await cookies();
  const hasSession = Boolean(store.get('vc_session')?.value);
  redirect(hasSession ? '/dashboard' : '/login');
}
