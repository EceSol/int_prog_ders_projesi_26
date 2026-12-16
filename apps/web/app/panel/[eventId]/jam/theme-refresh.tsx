'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import type { JamTheme } from '@/lib/server-api';

const CHECK_EVERY_MS = 60_000;

export function ThemeRefresh({ eventId, revealAt }: { eventId: string; revealAt: JamTheme['revealAt'] }) {
  const router = useRouter();
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function check() {
      if (pending.current || document.visibilityState !== 'visible') return;
      pending.current = true;
      const result = await api<Pick<JamTheme, 'revealAt' | 'revealed'>>(`/events/${eventId}/jam/theme`);
      pending.current = false;
      if (
        active &&
        document.visibilityState === 'visible' &&
        result.ok &&
        (result.data.revealed || result.data.revealAt !== revealAt)
      ) {
        router.refresh();
      }
    }

    function schedule() {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') timer = setTimeout(checkAndSchedule, CHECK_EVERY_MS);
    }

    function checkAndSchedule() {
      schedule();
      void check();
    }

    schedule();
    document.addEventListener('visibilitychange', checkAndSchedule);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', checkAndSchedule);
    };
  }, [eventId, revealAt, router]);

  return null;
}
