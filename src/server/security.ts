import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getSessionSecret } from './config.ts';
import type { RoleCode } from '../shared/wilayas.ts';

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  full_name: string;
  role_code: RoleCode;
  agency_id: number | null;
  provider_id: number | null;
  client_id: number | null;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashToken(rawToken: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(rawToken)
    .digest('hex');
}

export function generateRawSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function signQrTicketToken(ticketNumber: string): string {
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`SILAT-QR:${ticketNumber}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
  return `SLQ|${ticketNumber}|${sig}`;
}

export function extractTicketNumberFromScan(input: string): string {
  const trimmed = input.trim();
  if (trimmed.startsWith('SLQ|')) {
    const parts = trimmed.split('|');
    if (parts.length >= 2 && parts[1]) {
      return parts[1].trim();
    }
  }
  return trimmed;
}

export function hasRole(user: AuthUser | undefined, allowedRoles: RoleCode[]): boolean {
  if (!user) return false;
  if (user.role_code === 'SUPER_ADMIN') return true;
  return allowedRoles.includes(user.role_code);
}

export function requireAuthMiddleware(
  resolveUserByToken: (rawToken: string) => AuthUser | null
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match || !match[1]) {
      res.status(401).json({ error: 'Authentification requise (jeton Bearer absent).' });
      return;
    }
    const user = resolveUserByToken(match[1].trim());
    if (!user) {
      res.status(401).json({ error: 'Session expirée ou invalide.' });
      return;
    }
    req.user = user;
    next();
  };
}

export function requireRoles(allowedRoles: RoleCode[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!hasRole(req.user, allowedRoles)) {
      res.status(403).json({
        error: 'Accès refusé : permissions insuffisantes pour cette opération.',
      });
      return;
    }
    next();
  };
}
