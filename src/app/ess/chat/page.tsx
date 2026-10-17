/**
 * ESS > Chat — groups (made by reporting managers / HR / Admin) and
 * one-to-one messages, WhatsApp style. Everything lives in ChatPage; this
 * wrapper only provides the Suspense boundary useSearchParams needs.
 */

import { Suspense } from 'react';
import ChatPage from '@/components/chat/ChatPage';

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ChatPage />
    </Suspense>
  );
}
