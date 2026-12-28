import { Suspense } from 'react';
import ContactsClient from './contacts-client';

export default function ContactsPage() {
  return (
    <Suspense>
      <ContactsClient />
    </Suspense>
  );
}
