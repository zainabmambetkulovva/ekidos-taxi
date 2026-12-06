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

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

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
