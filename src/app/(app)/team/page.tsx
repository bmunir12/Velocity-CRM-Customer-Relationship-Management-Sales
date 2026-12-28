import { Suspense } from 'react';
import TeamClient from './team-client';

export default function TeamPage() {
  return (
    <Suspense>
      <TeamClient />
    </Suspense>
  );
}
