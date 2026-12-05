'use client';

import { CrashScreen } from '@/components/crash-screen';

export default function GlobalError({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="ru">
      <body style={{ margin: 0 }}>
        <CrashScreen error={error} />
      </body>
    </html>
  );
}
