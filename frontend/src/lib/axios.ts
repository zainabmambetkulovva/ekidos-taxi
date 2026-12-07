import axios from 'axios';
import { getToken, setToken, removeToken, scopeForPath } from '@/lib/auth-token';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://ekidos-taxi-production-587e.up.railway.app';

const api = axios.create({
  baseURL: `${API_URL}/api`,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor to add token
api.interceptors.request.use(
  (config) => {
    if (typeof window !== 'undefined') {
      const token = getToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Бардык водительдердин жалпы паролу (backend: DRIVER_PASSWORD)
const DRIVER_PASSWORD = '234756';
let reloginPromise: Promise<string | null> | null = null;

/** Водительди сактагыч маалыматы менен үнсүз кайра киргизет. Бир убакта бир гана аракет. */
export function silentDriverRelogin(): Promise<string | null> {
  if (reloginPromise) return reloginPromise;
  reloginPromise = (async () => {
    try {
      const info = JSON.parse(localStorage.getItem('driverInfo') || '{}');
      const attempts: [string, any][] = [];
      if (info.callsign) attempts.push(['/auth/callsign-login', { callsign: String(info.callsign), password: DRIVER_PASSWORD }]);
      if (info.phone) attempts.push(['/auth/driver/login', { phone: info.phone, password: DRIVER_PASSWORD }]);
      for (const [url, body] of attempts) {
        try {
          const { data } = await axios.post(`${API_URL}/api${url}`, body);
          if (data?.token) {
            setToken('driver', data.token);
            if (data.driver) localStorage.setItem('driverInfo', JSON.stringify({ ...info, ...data.driver }));
            return data.token as string;
          }
        } catch {}
      }
    } catch {}
    return null;
  })();
  const p = reloginPromise;
  p.finally(() => { setTimeout(() => { reloginPromise = null; }, 5000); });
  return p;
}

// Response interceptor for token refresh
api.interceptors.response.use(
  (response) => {
    // Сервер водительдин токенин жаңыртып берди — сактап коёбуз (кайра кирүүнүн кереги жок)
    const fresh = response.headers?.['x-new-token'];
    if (fresh && typeof window !== 'undefined') setToken(scopeForPath(), fresh);
    return response;
  },
  async (error) => {
    const originalRequest = error.config;
    const fresh = error.response?.headers?.['x-new-token'];
    if (fresh && typeof window !== 'undefined') setToken(scopeForPath(), fresh);

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;

      // Водитель: токен жараксыз болсо (мис. JWT_SECRET алмашса) — позывной + жалпы пароль менен өзү кайра кирет
      if (scopeForPath() === 'driver') {
        if (!String(originalRequest.url || '').includes('/auth/')) {
          const token = await silentDriverRelogin();
          if (token) {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          }
        }
        return Promise.reject(error);
      }

      try {
        const refreshToken = localStorage.getItem('refreshToken');
        if (refreshToken) {
          const { data } = await axios.post(`${API_URL}/api/auth/refresh`, { refreshToken });
          setToken('admin', data.token);
          originalRequest.headers.Authorization = `Bearer ${data.token}`;
          return api(originalRequest);
        }
      } catch (refreshError) {
        removeToken(scopeForPath());
        localStorage.removeItem('refreshToken');
        if (typeof window !== 'undefined') {
          window.location.href = '/';
        }
      }
    }

    return Promise.reject(error);
  }
);

export default api;
