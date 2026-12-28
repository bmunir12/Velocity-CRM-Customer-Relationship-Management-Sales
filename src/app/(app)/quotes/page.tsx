import { Suspense } from 'react';
import QuotesClient from './quotes-client';

export default function QuotesPage() {
  return (
    <Suspense>
      <QuotesClient />
    </Suspense>
  );
}
