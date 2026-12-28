import { Suspense } from 'react';
import PipelinesClient from './pipelines-client';

export default function PipelinesPage() {
  return (
    <Suspense>
      <PipelinesClient />
    </Suspense>
  );
}
