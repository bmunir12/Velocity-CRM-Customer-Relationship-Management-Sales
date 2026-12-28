import { Suspense } from 'react';
import DealsClient from './deals-client';

export default function DealsPage() {
  return (
    <Suspense>
      <DealsClient />
    </Suspense>
  );
}
