import { Suspense } from 'react';
import CommunicationsClient from './communications-client';

export default function CommunicationsPage() {
  return (
    <Suspense>
      <CommunicationsClient />
    </Suspense>
  );
}
