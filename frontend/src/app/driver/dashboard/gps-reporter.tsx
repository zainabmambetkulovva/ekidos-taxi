'use client';

import { useEffect } from 'react';
import { useDriverStore } from '@/store/useDriverStore';
import { connectSocket } from '@/lib/socket';

/**
 * Водительдин жайгашкан жерин серверге жиберет — колдонмонун БАРДЫК беттеринде (layout'та турат).
 * - 15 м жылса 5 сек сайын, турса 30 сек сайын
 * - колдонмо кайра ачылганда (навигатордон, чалуудан кийин) — дароо жаңы жерди жиберет
 * - байланыш кайра туташканда — акыркы жерди дароо жиберет
 * Эскертүү: браузер колдонмо фондо турганда GPS'ти токтотот — кайра ачылганда жаңыланат.
 */
export default function GpsReporter() {
  const lineStatus = useDriverStore(s => s.lineStatus);

  useEffect(() => {
    if (lineStatus === 'OFFLINE' || !navigator.geolocation) return;
    const socket = connectSocket();
    const driverInfo = localStorage.getItem('driverInfo');
    const driverId = driverInfo ? JSON.parse(driverInfo).id : null;
    if (!driverId) return;

    let last: { lat: number; lng: number; at: number } | null = null;
    let latest: { lat: number; lng: number } | null = null;

    const movedMeters = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
      const dLat = (b.lat - a.lat) * 111320;
      const dLng = (b.lng - a.lng) * 111320 * Math.cos(a.lat * Math.PI / 180);
      return Math.sqrt(dLat * dLat + dLng * dLng);
    };

    const send = (force = false) => {
      if (!latest) return;
      const now = Date.now();
      if (!force && last) {
        const since = now - last.at;
        if (since < 5000) return;
        if (since < 30000 && movedMeters(last, latest) < 15) return;
      }
      last = { ...latest, at: now };
      socket.emit('driver:location', { driverId, lat: latest.lat, lng: latest.lng });
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        latest = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        send(!last);
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );

    // Жылбай турса да 30 сек сайын акыркы жерди кайталайбыз (жаңы GPS суроосуз)
    const iv = setInterval(() => send(), 30000);

    // Колдонмого кайтканда (навигатор, чалуу, башка колдонмо) — жаңы жерди ДАРОО жиберебиз
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          latest = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          send(true);
        },
        () => send(true),
        { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 },
      );
    };
    const onConnect = () => send(true);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    socket.on('connect', onConnect);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      socket.off('connect', onConnect);
    };
  }, [lineStatus]);

  return null;
}
