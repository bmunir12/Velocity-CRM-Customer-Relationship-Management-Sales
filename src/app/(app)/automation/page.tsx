import { Suspense } from 'react';
import AutomationClient from './automation-client';

export default function AutomationPage() {
  return (
    <Suspense>
      <AutomationClient />
    </Suspense>
  );
}
