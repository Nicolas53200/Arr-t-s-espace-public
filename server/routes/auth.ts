import { Router } from "express";
import type { Response } from "express";
import bcrypt from "bcryptjs";
import type { AuthenticatedRequest } from "../types.js";
import { requireAuth, signToken } from "../middleware/auth.js";
import { getPool } from "../db/pool.js";
import { creerJeton, courrielValide, empreinteJeton, lienApplication, motDePasseValide } from "../services/access-tokens.js";
import { envoyerCourriel } from "../services/mailer.js";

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

router.post("/accept-invitation", async (req: AuthenticatedRequest, res: Response) => {
  const { token, password } = req.body as { token?: string; password?: string };
  if (!token || !motDePasseValide(password ?? "")) {
    res.status(400).json({ data: null, success: false, error: "Le lien est invalide ou le mot de passe comporte moins de 12 caractères." });
    return;
  }
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.invitation_hash', $1, true)", [empreinteJeton(token)]);
    const invitationResult = await client.query<{ id: string; tenant_id: string; email: string; nom: string; role: LoginRow["role"] }>(
      `SELECT id, tenant_id, email, nom, role FROM user_invitations
       WHERE token_hash = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
       FOR UPDATE`,
      [empreinteJeton(token)],
    );
    const invitation = invitationResult.rows[0];
    if (!invitation) {
      await client.query("ROLLBACK");
      res.status(400).json({ data: null, success: false, error: "Cette invitation est invalide, révoquée ou expirée." });
      return;
    }
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [invitation.tenant_id]);
    await client.query("SELECT set_config('app.login_email', $1, true)", [invitation.email]);
    const existing = await client.query<{ id: string }>("SELECT id FROM users WHERE lower(email) = $1 LIMIT 1", [invitation.email]);
    if (existing.rows.length) {
      await client.query("ROLLBACK");
      res.status(409).json({ data: null, success: false, error: "Un compte existe déjà pour cette adresse. Contactez l’administrateur de la commune." });
      return;
    }
    const passwordHash = await bcrypt.hash(password!, 12);
    const user = await client.query<LoginRow>(
      `INSERT INTO users (tenant_id, nom, email, password_hash, role, actif)
       VALUES ($1, $2, $3, $4, $5, true)
       RETURNING id, nom, email, role, tenant_id, password_hash,
         ''::text AS tenant_nom, ''::text AS tenant_code_postal, ''::text AS tenant_siren, '{}'::jsonb AS tenant_configuration`,
      [invitation.tenant_id, invitation.nom, invitation.email, passwordHash, invitation.role],
    );
    await client.query("UPDATE user_invitations SET accepted_at = now() WHERE id = $1", [invitation.id]);
    await client.query("COMMIT");
    res.json({ data: { id: user.rows[0]!.id, email: user.rows[0]!.email }, success: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Erreur d'acceptation d'invitation :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de finaliser l’invitation." });
  } finally {
    client.release();
  }
});

router.post("/forgot-password", async (req: AuthenticatedRequest, res: Response) => {
  const email = String((req.body as { email?: string }).email ?? "").trim().toLowerCase();
  const response = { data: { message: "Si cette adresse correspond à un compte actif, un lien de réinitialisation va être envoyé." }, success: true };
  if (!courrielValide(email)) {
    res.json(response);
    return;
  }
  const client = await getPool().connect();
  let recipient: { id: string; tenant_id: string; nom: string; email: string } | undefined;
  let rawToken = "";
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.login_email', $1, true)", [email]);
    const found = await client.query<{ id: string; tenant_id: string; nom: string; email: string }>(
      `SELECT u.id, u.tenant_id, u.nom, u.email FROM users u
       JOIN tenants t ON t.id = u.tenant_id
       WHERE lower(u.email) = $1 AND u.actif = true AND t.actif = true LIMIT 1`,
      [email],
    );
    recipient = found.rows[0];
    if (recipient) {
      await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [recipient.tenant_id]);
      rawToken = creerJeton();
      await client.query("UPDATE password_reset_tokens SET used_at = now() WHERE tenant_id = $1 AND user_id = $2 AND used_at IS NULL", [recipient.tenant_id, recipient.id]);
      await client.query(
        `INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, now() + interval '45 minutes')`,
        [recipient.tenant_id, recipient.id, empreinteJeton(rawToken)],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Erreur de préparation du mot de passe oublié :", error);
    res.json(response);
    return;
  } finally {
    client.release();
  }
  if (recipient && rawToken) {
    try {
      await envoyerCourriel({
        to: recipient.email,
        subject: "Réinitialisation du mot de passe Actes360",
        text: `Bonjour ${recipient.nom},\n\nUtilisez ce lien dans les 45 prochaines minutes pour choisir un nouveau mot de passe :\n${lienApplication("/mot-de-passe/reinitialiser", rawToken)}\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.`,
      });
    } catch (error) {
      console.warn("Courriel de réinitialisation non envoyé :", error instanceof Error ? error.message : "erreur inconnue");
    }
  }
  res.json(response);
});

router.post("/reset-password", async (req: AuthenticatedRequest, res: Response) => {
  const { token, password } = req.body as { token?: string; password?: string };
  if (!token || !motDePasseValide(password ?? "")) {
    res.status(400).json({ data: null, success: false, error: "Lien invalide ou mot de passe de moins de 12 caractères." });
    return;
  }
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const tokenHash = empreinteJeton(token);
    await client.query("SELECT set_config('app.password_reset_hash', $1, true)", [tokenHash]);
    const result = await client.query<{ tenant_id: string; user_id: string }>(
      `SELECT tenant_id, user_id FROM password_reset_tokens
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() FOR UPDATE`,
      [tokenHash],
    );
    const reset = result.rows[0];
    if (!reset) {
      await client.query("ROLLBACK");
      res.status(400).json({ data: null, success: false, error: "Ce lien est invalide ou expiré." });
      return;
    }
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [reset.tenant_id]);
    const passwordHash = await bcrypt.hash(password!, 12);
    await client.query("UPDATE users SET password_hash = $1 WHERE tenant_id = $2 AND id = $3", [passwordHash, reset.tenant_id, reset.user_id]);
    await client.query("UPDATE password_reset_tokens SET used_at = now() WHERE tenant_id = $1 AND user_id = $2 AND used_at IS NULL", [reset.tenant_id, reset.user_id]);
    await client.query("COMMIT");
    res.json({ data: null, success: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Erreur de réinitialisation du mot de passe :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de réinitialiser le mot de passe." });
  } finally {
    client.release();
  }
});

router.post("/change-password", requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
  if (!currentPassword || !motDePasseValide(newPassword ?? "")) {
    res.status(400).json({ data: null, success: false, error: "Le nouveau mot de passe doit comporter au moins 12 caractères." });
    return;
  }
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [req.user!.tenant_id]);
    const { rows } = await client.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE tenant_id = $1 AND id = $2 AND actif = true FOR UPDATE",
      [req.user!.tenant_id, req.user!.id],
    );
    if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) {
      await client.query("ROLLBACK");
      res.status(400).json({ data: null, success: false, error: "Le mot de passe actuel est incorrect." });
      return;
    }
    await client.query("UPDATE users SET password_hash = $1 WHERE tenant_id = $2 AND id = $3", [await bcrypt.hash(newPassword!, 12), req.user!.tenant_id, req.user!.id]);
    await client.query("COMMIT");
    res.json({ data: null, success: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Erreur de changement de mot de passe :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de modifier le mot de passe." });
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
