import { Suspense } from 'react';
import ProductsClient from './products-client';

export default function ProductsPage() {
  return (
    <Suspense>
      <ProductsClient />
    </Suspense>
  );
}
