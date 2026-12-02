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

export const authenticateToken = (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access denied. No token provided.' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'secret') as any;
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(403).json({ error: 'Invalid or expired token.' });
  }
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
