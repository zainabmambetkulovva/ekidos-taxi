import { io, Socket } from 'socket.io-client';
import { getToken } from '@/lib/auth-token';

// HARDCODED production URL - not dependent on env vars
const SOCKET_URL = 'https://ekidos-taxi-production-587e.up.railway.app';

let socket: Socket | null = null;
// Туташууда колдонулган токен — кирүү/чыгуудан кийин токен өзгөрсө кайра туташабыз
let connectedToken: string | null = null;

const currentToken = (): string | null => {
  try { return typeof window !== 'undefined' ? getToken() : null; } catch { return null; }
};

export function getSocket(): Socket {
  if (!socket) {
    socket = io(SOCKET_URL, {
      // Сервер ким экенин билиши үчүн (админ бөлмөсү, чат, жеке билдирүүлөр)
      auth: (cb) => {
        connectedToken = currentToken();
        cb({ token: connectedToken });
      },
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      transports: ['websocket', 'polling'],
    });
    socket.on('connect', () => {
      console.log('[Socket] Connected:', socket?.id);
    });
    socket.on('connect_error', (err) => {
      console.log('[Socket] Error:', err.message);
    });
  }
  return socket;
}

export function connectSocket(): Socket {
  const s = getSocket();
  if (!s.connected) {
    s.connect();
  } else if (currentToken() !== connectedToken) {
    // Жаңы кирүү (же чыгуу) — жаңы токен менен кайра туташуу
    s.disconnect();
    s.connect();
  }
  return s;
}

export function disconnectSocket(): void {
  if (socket?.connected) {
    socket.disconnect();
  }
}
