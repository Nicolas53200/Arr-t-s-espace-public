import { Router } from "express";
import type { Response } from "express";
import bcrypt from "bcryptjs";
import type { AuthenticatedRequest } from "../types.js";
import { requireAuth, signToken } from "../middleware/auth.js";
import { getPool } from "../db/pool.js";

const router = Router();

interface LoginRow {
  id: string;
  nom: string;
  email: string;
  role: "admin" | "redacteur" | "lecteur";
  tenant_id: string;
  password_hash: string;
  tenant_nom: string;
  tenant_code_postal: string;
  tenant_siren: string;
  tenant_configuration: Record<string, unknown>;
}

function safeUser(row: LoginRow) {
  return {
    id: row.id,
    nom: row.nom,
    email: row.email,
    role: row.role,
    tenant_id: row.tenant_id,
  };
}

/**
 * POST /api/auth/login
 * Authentifie un compte stocké dans PostgreSQL et renvoie un jeton de session.
 */
router.post("/login", async (req: AuthenticatedRequest, res: Response) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email?.trim() || !password) {
    res.status(400).json({ data: null, success: false, error: "Email et mot de passe requis" });
    return;
  }

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.login_email', $1, true)", [email.trim().toLowerCase()]);
    const result = await client.query<LoginRow>(
      `SELECT u.id, u.nom, u.email, u.role, u.tenant_id, u.password_hash,
              t.nom AS tenant_nom, t.code_postal AS tenant_code_postal,
              t.siren AS tenant_siren, t.configuration AS tenant_configuration
       FROM users u
       JOIN tenants t ON t.id = u.tenant_id
       WHERE lower(u.email) = $1 AND u.actif = true AND t.actif = true
       LIMIT 1`,
      [email.trim().toLowerCase()],
    );
    const row = result.rows[0];
    if (!row || !(await bcrypt.compare(password, row.password_hash))) {
      await client.query("ROLLBACK");
      res.status(401).json({ data: null, success: false, error: "Identifiants incorrects" });
      return;
    }

    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [row.tenant_id]);
    await client.query("UPDATE users SET derniere_connexion = now() WHERE id = $1 AND tenant_id = $2", [row.id, row.tenant_id]);
    await client.query("COMMIT");

    const tenantConfiguration = row.tenant_configuration ?? {};
    const token = signToken(safeUser(row));
    res.json({
      data: {
        token,
        user: safeUser(row),
        tenant: {
          id: row.tenant_id,
          nom: row.tenant_nom,
          code_postal: row.tenant_code_postal,
          siren: row.tenant_siren,
          ...tenantConfiguration,
        },
      },
      success: true,
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Erreur lors du login :", err);
    res.status(500).json({ data: null, success: false, error: "Erreur interne du serveur" });
  } finally {
    client.release();
  }
});

/**
 * GET /api/auth/me
 * Renvoie les informations du jeton validé.
 */
router.get("/me", requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ data: req.user, success: true });
});

router.post("/logout", requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  // Les jetons sont de courte durée et côté client, la déconnexion les supprime.
  res.json({ data: null, success: true });
});

export default router;
