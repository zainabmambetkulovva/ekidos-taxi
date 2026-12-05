'use client';

import { useEffect } from 'react';

/**
 * Колдонмону ӨЗҮ жаңыртат — водитель refresh басуунун кереги жок.
 *  - жаңы версия чыкса (service worker кабарлайт же /api/version көрсөтөт) — ыңгайлуу учурда кайра жүктөлөт:
 *    колдонмо фондо болсо дароо; экранда болсо — терезе/форма ачык эмес, заказ сунушу жок кезде
 *  - жаңы версиядан кийин эски файлдар табылбай калса (ChunkLoadError) — өзү кайра жүктөлөт
 * Линия статусу, активдүү заказ ж.б. localStorage'да сакталат — кайра жүктөлгөндө жоголбойт.
 */

const MY_VERSION = process.env.NEXT_PUBLIC_BUILD_ID || 'dev';

function reloadedRecently(key: string, max: number, windowMs: number): boolean {
  try {
    const now = Date.now();
    const list: number[] = JSON.parse(sessionStorage.getItem(key) || '[]').filter((t: number) => now - t < windowMs);
    if (list.length >= max) return true;
    list.push(now);
    sessionStorage.setItem(key, JSON.stringify(list));
  } catch {}
  return false;
}

function isSafeToReload(): boolean {
  if (document.visibilityState !== 'visible') return true;
  if ((window as any).__ekidosOfferOpen) return false; // жаңы заказ экраны ачык
  if (document.querySelector('[role="dialog"]')) return false; // диспетчердин формасы ж.б.
  const el = document.activeElement as HTMLElement | null;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return false;
  return true;
}

export function UpdateWatcher() {
  useEffect(() => {
    let pending = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const scheduleReload = () => {
      if (pending) return;
      // Ушул версия үчүн кайра-кайра жүктөлүп калбасын (CDN кечиксе ж.б.)
      if (reloadedRecently('ekidos-update-reloads', 3, 10 * 60 * 1000)) return;
      pending = true;
      const tryReload = () => {
        if (isSafeToReload()) window.location.reload();
      };
      tryReload();
      timer = setInterval(tryReload, 3000);
    };

    // 1) Service worker: "жаңы версия орнотулду"
    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'EKIDOS_NEW_VERSION') return;
      try { (event.source as ServiceWorker | null)?.postMessage({ type: 'EKIDOS_ACK' }); } catch {}
      scheduleReload();
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    // 2) Резерв: версияны өзүбүз текшеребиз (2 мүнөт сайын жана колдонмого кайтканда)
    const checkVersion = async () => {
      if (MY_VERSION === 'dev' || pending) return;
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return;
        const { version } = await res.json();
        if (version && version !== 'dev' && version !== MY_VERSION) scheduleReload();
      } catch {}
    };
    const iv = setInterval(checkVersion, 2 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        checkVersion();
        navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    // 3) Эски файлдар жүктөлбөй калса — бир жолу кайра жүктөө
    const isChunkError = (msg: string) =>
      /ChunkLoadError|Loading chunk [\w-]+ failed|Loading CSS chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(msg);
    const recover = (msg: string) => {
      if (!isChunkError(msg)) return;
      if (reloadedRecently('ekidos-chunk-reloads', 2, 5 * 60 * 1000)) return;
      window.location.reload();
    };
    const onError = (e: ErrorEvent) => recover(String(e?.message || e?.error?.message || ''));
    const onRejection = (e: PromiseRejectionEvent) => recover(String(e?.reason?.message || e?.reason || ''));
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);

    return () => {
      if (timer) clearInterval(timer);
      clearInterval(iv);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  return null;
}
