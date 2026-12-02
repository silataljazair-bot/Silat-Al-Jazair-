import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { getEnvAdminPasscode } from '../config.ts';
import { nextDocumentNumber, runInTransaction, writeAuditLog } from '../db.ts';
import {
  generateRawSessionToken,
  hashPassword,
  hashToken,
  verifyPassword,
  type AuthUser,
  type AuthedRequest,
} from '../security.ts';
import type { RoleCode } from '../../shared/wilayas.ts';

export function resolveSessionUser(db: DatabaseSync, rawToken: string): AuthUser | null {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.email, u.full_name, u.role_code, u.agency_id, u.provider_id,
              (SELECT c.id FROM clients c WHERE c.user_id = u.id LIMIT 1) as client_id
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND u.is_active = 1 AND s.expires_at > datetime('now')`
    )
    .get(tokenHash) as
    | {
        id: number;
        username: string;
        email: string;
        full_name: string;
        role_code: RoleCode;
        agency_id: number | null;
        provider_id: number | null;
        client_id: number | null;
      }
    | undefined;
  return row ?? null;
}

export function createSessionForUser(db: DatabaseSync, userId: number): string {
  const rawToken = generateRawSessionToken();
  const tokenHash = hashToken(rawToken);
  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES (?, ?, datetime('now', '+7 days'))`
  ).run(tokenHash, userId);
  return rawToken;
}

export function createAuthRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get('/bootstrap-status', (_req, res) => {
    const founder = db
      .prepare(`SELECT id, username, email, full_name FROM users WHERE role_code = 'SUPER_ADMIN' LIMIT 1`)
      .get();
    const envPasscodeConfigured = getEnvAdminPasscode().length > 0;
    const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    res.json({
      founderClaimed: Boolean(founder),
      envPasscodeConfigured,
      usersCount,
    });
  });

  // First-run atomic Founder bootstrap (locks itself once SUPER_ADMIN exists or env passcode is configured)
  router.post('/bootstrap-founder', (req, res) => {
    try {
      const { password, email, fullName } = req.body as {
        password?: string;
        email?: string;
        fullName?: string;
      };
      const envPasscode = getEnvAdminPasscode();
      const chosenPass = envPasscode || (password || '').trim();
      if (chosenPass.length < 6) {
        res.status(400).json({
          error: 'Le mot de passe fondateur doit contenir au moins 6 caractères.',
        });
        return;
      }

      const result = runInTransaction(db, () => {
        const existing = db
          .prepare(`SELECT id FROM users WHERE role_code = 'SUPER_ADMIN' LIMIT 1`)
          .get();
        if (existing) {
          throw new Error('Le compte Fondateur (SUPER ADMIN) est déjà initialisé.');
        }
        const passHash = hashPassword(chosenPass);
        const cleanEmail = (email || 'fondateur@silat-aldjazair.dz').trim().toLowerCase();
        const cleanName = (fullName || 'Abdelaaziz Bendjebour').trim();
        const ins = db
          .prepare(
            `INSERT INTO users (username, email, full_name, phone, role_code, agency_id, password_hash)
             VALUES ('fondateur', ?, ?, '045 41 22 10', 'SUPER_ADMIN', 1, ?)`
          )
          .run(cleanEmail, cleanName, passHash);
        const userId = Number(ins.lastInsertRowid);
        const token = createSessionForUser(db, userId);
        writeAuditLog(db, {
          actorUserId: userId,
          actorName: cleanName,
          actorRole: 'SUPER_ADMIN',
          action: 'BOOTSTRAP_FONDATEUR',
          targetType: 'user',
          targetId: String(userId),
          details: { email: cleanEmail },
        });
        return {
          token,
          user: resolveSessionUser(db, token),
        };
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/login', (req, res) => {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    const cleanId = (identifier || '').trim().toLowerCase();
    const pass = (password || '').trim();
    if (!cleanId || !pass) {
      res.status(400).json({ error: 'Identifiant et mot de passe requis.' });
      return;
    }

    // Check optional SILAT_ADMIN_PASSCODE override for founder login
    const envAdminPass = getEnvAdminPasscode();
    const userRow = db
      .prepare(
        `SELECT id, username, email, full_name, role_code, password_hash, is_active
         FROM users
         WHERE LOWER(username) = ? OR LOWER(email) = ?`
      )
      .get(cleanId, cleanId) as
      | {
          id: number;
          username: string;
          email: string;
          full_name: string;
          role_code: RoleCode;
          password_hash: string;
          is_active: number;
        }
      | undefined;

    if (!userRow || !userRow.is_active) {
      res.status(401).json({ error: 'Identifiants invalides ou compte désactivé.' });
      return;
    }

    const isEnvAdminMatch =
      userRow.role_code === 'SUPER_ADMIN' && envAdminPass.length > 0 && pass === envAdminPass;
    const isPasswordMatch = isEnvAdminMatch || verifyPassword(pass, userRow.password_hash);
    if (!isPasswordMatch) {
      res.status(401).json({ error: 'Identifiants invalides.' });
      return;
    }

    const token = createSessionForUser(db, userRow.id);
    const user = resolveSessionUser(db, token);
    writeAuditLog(db, {
      actorUserId: userRow.id,
      actorName: userRow.full_name,
      actorRole: userRow.role_code,
      action: 'CONNEXION',
      targetType: 'session',
      targetId: String(userRow.id),
    });

    res.json({ token, user });
  });

  router.post('/register-voyageur', (req, res) => {
    try {
      const { fullName, email, phone, wilayaCode, password } = req.body as {
        fullName?: string;
        email?: string;
        phone?: string;
        wilayaCode?: string;
        password?: string;
      };
      if (!fullName?.trim() || !email?.trim() || !phone?.trim() || !password || password.length < 6) {
        res.status(400).json({
          error: 'Nom complet, email, téléphone et mot de passe (6+ caractères) sont requis.',
        });
        return;
      }

      const cleanEmail = email.trim().toLowerCase();
      const result = runInTransaction(db, () => {
        const exists = db
          .prepare('SELECT id FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?')
          .get(cleanEmail, cleanEmail);
        if (exists) {
          throw new Error('Un compte existe déjà avec cet email.');
        }

        const passHash = hashPassword(password);
        const uRes = db
          .prepare(
            `INSERT INTO users (username, email, full_name, phone, role_code, password_hash)
             VALUES (?, ?, ?, ?, 'CLIENT_VOYAGEUR', ?)`
          )
          .run(cleanEmail, cleanEmail, fullName.trim(), phone.trim(), passHash);
        const userId = Number(uRes.lastInsertRowid);

        const clientCode = nextDocumentNumber(db, 'CLIENT', 'CLI');
        db.prepare(
          `INSERT INTO clients (code, user_id, full_name, phone, email, wilaya_code, segment, units_balance)
           VALUES (?, ?, ?, ?, ?, ?, 'VOYAGEUR Web', 0)`
        ).run(
          clientCode,
          userId,
          fullName.trim(),
          phone.trim(),
          cleanEmail,
          wilayaCode || '27'
        );

        const token = createSessionForUser(db, userId);
        return { token, user: resolveSessionUser(db, token) };
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/me', (req: AuthedRequest, res) => {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match?.[1]) {
      res.status(401).json({ error: 'Non authentifié.' });
      return;
    }
    const user = resolveSessionUser(db, match[1].trim());
    if (!user) {
      res.status(401).json({ error: 'Session expirée.' });
      return;
    }
    res.json({ user });
  });

  router.post('/logout', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]) {
      const tokenHash = hashToken(match[1].trim());
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }
    res.json({ ok: true });
  });

  return router;
}
