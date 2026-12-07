/**
 * Кирүү токендери: админ панели жана водитель колдонмосу ӨЗҮНЧӨ сактайт.
 * Мурун экөө бир 'token' ачкычын бөлүшчү — бир телефондо экөө ачылса, акыркы кирген
 * экинчисинин токенин алмаштырып, админ панель водительдин укугу менен калчу.
 */
export type TokenScope = 'admin' | 'driver';

const KEYS: Record<TokenScope, string> = {
  admin: 'ekidos-admin-token',
  driver: 'ekidos-driver-token',
};
const LEGACY_KEY = 'token';

function roleOf(token: string | null): string | null {
  if (!token) return null;
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).role || null;
  } catch {
    return null;
  }
}

/** Ушул беттин токени: /admin/... — админдики, калганы — водительдики */
export function scopeForPath(path?: string): TokenScope {
  const p = path ?? (typeof window !== 'undefined' ? window.location.pathname : '');
  return p.startsWith('/admin') ? 'admin' : 'driver';
}

// Эски 'token' ачкычындагы токенди ээсине жараша туура жерге көчүрөбүз (бир жолу)
function migrateLegacy() {
  try {
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (!legacy) return;
    const role = roleOf(legacy);
    // Ролу жок эски токен — бул телефондо водитель кирген болсо, водительдики
    const scope: TokenScope =
      role === 'DRIVER' || (!role && localStorage.getItem('driverInfo') && !localStorage.getItem('adminInfo')) ? 'driver' : 'admin';
    if (!localStorage.getItem(KEYS[scope])) localStorage.setItem(KEYS[scope], legacy);
  } catch {}
}

export function getToken(scope: TokenScope = scopeForPath()): string | null {
  if (typeof window === 'undefined') return null;
  try {
    migrateLegacy();
    return localStorage.getItem(KEYS[scope]);
  } catch {
    return null;
  }
}

export function setToken(scope: TokenScope, token: string) {
  try {
    localStorage.setItem(KEYS[scope], token);
    // Эски версиядагы ачык беттер үчүн
    localStorage.setItem(LEGACY_KEY, token);
  } catch {}
}

export function removeToken(scope: TokenScope) {
  try {
    const current = localStorage.getItem(KEYS[scope]);
    localStorage.removeItem(KEYS[scope]);
    if (localStorage.getItem(LEGACY_KEY) === current) localStorage.removeItem(LEGACY_KEY);
  } catch {}
}
