import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type SilatEnv = 'development' | 'test' | 'production';

export function getSilatEnv(): SilatEnv {
  const raw = (process.env.SILAT_ENV || process.env.NODE_ENV || 'development').toLowerCase();
  if (raw === 'test') return 'test';
  if (raw === 'production') return 'production';
  return 'development';
}

export function getDbPath(): string {
  if (process.env.SILAT_DB_PATH && process.env.SILAT_DB_PATH.trim() !== '') {
    return process.env.SILAT_DB_PATH.trim();
  }
  const env = getSilatEnv();
  if (env === 'test') {
    return path.resolve(process.cwd(), 'data', 'silat-test.db');
  }
  if (env === 'production') {
    return path.resolve(process.cwd(), 'data', 'silat-prod.db');
  }
  return path.resolve(process.cwd(), 'data', 'silat-dev.db');
}

export function ensureDataDirectory(dbPath: string): void {
  if (dbPath === ':memory:') return;
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const RUNTIME_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

export function getSessionSecret(): string {
  return process.env.SILAT_SESSION_SECRET?.trim() || RUNTIME_SESSION_SECRET;
}

export function getEnvAdminPasscode(): string {
  return process.env.SILAT_ADMIN_PASSCODE?.trim() || '';
}

export function getCibEdahabiaConfig(): {
  enabled: boolean;
  configured: boolean;
  statusMessage: string;
} {
  const enabled = process.env.CIB_EDAHABIA_ENABLED === 'true';
  const hasMerchant = Boolean(process.env.CIB_EDAHABIA_MERCHANT_ID?.trim());
  const hasKey = Boolean(process.env.CIB_EDAHABIA_API_KEY?.trim());
  const configured = enabled && hasMerchant && hasKey;
  return {
    enabled,
    configured,
    statusMessage: configured
      ? 'Passerelle CIB / Edahabia configurée et prête.'
      : 'En attente des identifiants marchands SATIM/Algérie Poste (CIB_EDAHABIA_MERCHANT_ID, CIB_EDAHABIA_API_KEY) et des autorisations requises.',
  };
}
