'use client';

import { useEffect } from 'react';

/**
 * Ката чыкканда ак экран калбасын — "Кайра жүктөлүүдө..." көрсөтүп, колдонмону өзү калыбына келтирет.
 */
export function CrashScreen({ error }: { error?: Error & { digest?: string } }) {
  useEffect(() => {
    console.error('[EKIDOS] page crashed:', error);
    let allowed = true;
    try {
      const now = Date.now();
      const list: number[] = JSON.parse(sessionStorage.getItem('ekidos-crash-reloads') || '[]').filter((t: number) => now - t < 5 * 60 * 1000);
      allowed = list.length < 3;
      if (allowed) {
        list.push(now);
        sessionStorage.setItem('ekidos-crash-reloads', JSON.stringify(list));
      }
    } catch {}
    if (!allowed) return;
    const t = setTimeout(() => window.location.reload(), 2500);
    return () => clearTimeout(t);
  }, [error]);

  return (
    <div style={{ minHeight: '100vh', background: '#0b1220', color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center', fontFamily: 'Arial, sans-serif' }}>
      <div style={{ fontSize: 34, fontWeight: 900, marginBottom: 16 }}>
        EKIDOS <span style={{ color: '#ef4444' }}>TAXI</span>
      </div>
      <div style={{ fontSize: 18, marginBottom: 8 }}>Кайра жүктөлүүдө… / Перезагрузка…</div>
      <div style={{ fontSize: 13, color: '#94a3b8', marginBottom: 24 }}>Бир нече секунд күтүңүз</div>
      <button
        onClick={() => window.location.reload()}
        style={{ background: '#dc2626', color: '#fff', border: 0, borderRadius: 14, padding: '14px 28px', fontSize: 16, fontWeight: 800 }}
      >
        Кайра жүктөө
      </button>
    </div>
  );
}
