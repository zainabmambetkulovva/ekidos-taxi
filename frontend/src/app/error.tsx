'use client';

import { CrashScreen } from '@/components/crash-screen';

export default function Error({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CrashScreen error={error} />;
}
