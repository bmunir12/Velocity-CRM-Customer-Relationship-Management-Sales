import { Suspense } from 'react';
import ActivitiesClient from './activities-client';

export default function ActivitiesPage() {
  return (
    <Suspense>
      <ActivitiesClient />
    </Suspense>
  );
}
