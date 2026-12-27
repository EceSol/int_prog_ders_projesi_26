'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export function ScanRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = window.setInterval(() => router.refresh(), 8_000);
    return () => window.clearInterval(timer);
  }, [router]);
  return null;
}
