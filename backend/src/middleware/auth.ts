import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export type UserRole = 'CUSTOMER' | 'SUPPLIER' | 'ACCOUNTANT' | 'PROCUREMENT' | 'SUPER_ADMIN';

export interface AuthPrincipal {
  sub: string;
  role: UserRole;
  userId?: string;
  cardNumber?: string;
  staffId?: string;
  username?: string;
  fullName?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthPrincipal;
    }
  }
}

export const AUTH_COOKIE_NAME = 'sip_auth_token';

export function signAuthToken(principal: AuthPrincipal): string {
  return jwt.sign(principal, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAuthToken(token: string): AuthPrincipal {
  return jwt.verify(token, env.jwtSecret) as AuthPrincipal;
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = req.cookies?.[AUTH_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }
  return null;
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة' });
    return;
  }
  try {
    req.auth = verifyAuthToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً' });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({ error: 'يرجى تسجيل الدخول للمتابعة' });
      return;
    }
    if (!allowedRoles.includes(req.auth.role)) {
      res.status(403).json({ error: 'ليس لديك صلاحية تنفيذ هذا الإجراء' });
      return;
    }
    next();
  };
}
