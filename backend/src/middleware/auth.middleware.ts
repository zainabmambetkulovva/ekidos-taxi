import express, { Request, Response, NextFunction } from 'express';
import type { Express } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthRequest extends express.Request {
  user?: {
    id: string;
    email?: string;
    role: string;
  };
  file?: Express.Multer.File;
  files?: Express.Multer.File[];
}

const SECRET = () => process.env.JWT_SECRET || 'secret';

/**
 * Токенди текшерүү.
 * Водитель: мөөнөтү бүткөн токен да кабыл алынат (кол тамгасы туура болсо) — улгайган водительдер колдонмодон
 * чыгып кайра кирбейт; ордуна жаңы токен `x-new-token` header'де кайтарылат, колдонмо аны өзү сактайт.
 * Админ/диспетчер: мөөнөтү бүтсө 401 — колдонмо refresh токен менен өзү жаңыртат.
 */
export function verifyAppToken(token: string): any | null {
  try {
    const decoded: any = jwt.verify(token, SECRET(), { ignoreExpiration: true });
    const expired = decoded?.exp && decoded.exp * 1000 < Date.now();
    if (expired && decoded.role !== 'DRIVER') return null;
    return decoded;
  } catch {
    return null;
  }
}

// Жараксыз токендерди логго жазуу (мүнөтүнө бир жолудан көп эмес)
let lastAuthLog = 0;
let authFailures = 0;
function logAuthFailure(req: AuthRequest) {
  authFailures++;
  const now = Date.now();
  if (now - lastAuthLog < 60_000) return;
  lastAuthLog = now;
  console.warn(`🔒 Жараксыз токен (${authFailures} жолу): ${req.method} ${req.originalUrl?.split('?')[0]} — колдонмо өзү кайра кирет. JWT_SECRET алмашса ушундай болот.`);
  authFailures = 0;
}

export const authenticateToken = (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  const decoded = verifyAppToken(token);
  if (!decoded) {
    logAuthFailure(req);
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }
  req.user = decoded;

  // Водительдин токени 7 күндөн аз калса же бүтсө — жаңысын беребиз
  if (decoded.role === 'DRIVER' && (!decoded.exp || decoded.exp * 1000 - Date.now() < 7 * 24 * 60 * 60 * 1000)) {
    const { iat, exp, ...claims } = decoded;
    res.setHeader('x-new-token', jwt.sign(claims, SECRET(), { expiresIn: '30d' }));
  }
  next();
};

export const authorizeRoles = (...roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
    }
    next();
  };
};

/** Админ же диспетчер (водитель/клиент эмес) */
export const isStaff = (user?: { role?: string } | null): boolean =>
  !!user && !!user.role && user.role !== 'DRIVER' && user.role !== 'CLIENT';

/** authenticateToken'дон кийин колдонулат: админ/диспетчер гана */
export const requireStaff = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!isStaff(req.user)) {
    return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
  }
  next();
};
