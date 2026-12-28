import { Suspense } from 'react';
import type { Metadata } from 'next';
import { VerifyEmailContent } from './verify-email-content';

export const metadata: Metadata = { title: 'Verify your email' };

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmailContent />
    </Suspense>
  );
}
