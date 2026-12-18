import { Router } from "express";
import type { Response } from "express";
import type { AuthenticatedRequest } from "../types.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { tenantQuery, withTenantTransaction } from "../db/pool.js";
import { creerJeton, courrielValide, empreinteJeton, lienApplication } from "../services/access-tokens.js";
import { envoyerCourriel } from "../services/mailer.js";

const router = Router();
const ROLES = new Set(["admin", "redacteur", "lecteur"]);

router.get("/users", requireAuth, requireRole("admin"), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { rows } = await tenantQuery<{ id: string; nom: string; email: string; role: string; actif: boolean; derniere_connexion: string | null; date_creation: string }>(
      req.tenantId!,
      `SELECT id, nom, email, role, actif, derniere_connexion, created_at::date::text AS date_creation
       FROM users WHERE tenant_id = $1 ORDER BY nom, email`,
      [req.tenantId],
    );
    res.json({ data: rows, success: true });
  } catch (error) {
    console.error("Erreur de lecture des utilisateurs :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de charger les utilisateurs." });
  }
});

router.get("/invitations", requireAuth, requireRole("admin"), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { rows } = await tenantQuery(
      req.tenantId!,
      `SELECT id, nom, email, role, expires_at, created_at
       FROM user_invitations
       WHERE tenant_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC`,
      [req.tenantId],
    );
    res.json({ data: rows, success: true });
  } catch (error) {
    console.error("Erreur de lecture des invitations :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de charger les invitations." });
  }
});

router.patch("/tenant-configuration", requireAuth, requireRole("admin"), async (req: AuthenticatedRequest, res: Response) => {
  const allowed = ["nom", "logo", "adresse", "telephone", "email_contact", "devise", "nom_maire", "titre_maire", "tampon"] as const;
  const body = req.body as Record<string, unknown>;
  const configuration: Record<string, string> = {};
  for (const key of allowed) {
    if (key === "nom" || body[key] === undefined) continue;
    const value = body[key];
    if (typeof value !== "string" || value.length > (key === "logo" || key === "tampon" ? 700_000 : 500)) {
      res.status(400).json({ data: null, success: false, error: `Valeur invalide pour ${key}.` });
      return;
    }
    if ((key === "logo" || key === "tampon") && value && !/^data:image\/(?:png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(value)) {
      res.status(400).json({ data: null, success: false, error: "Les images du PDF doivent être au format PNG ou JPEG." });
      return;
    }
    configuration[key] = value.trim();
  }
  const nom = body.nom;
  if (nom !== undefined && (typeof nom !== "string" || !nom.trim() || nom.length > 200)) {
    res.status(400).json({ data: null, success: false, error: "Le nom de la collectivité est invalide." });
    return;
  }
  try {
    const updated = await withTenantTransaction(req.tenantId!, async (client) => {
      const { rows } = await client.query<{ nom: string; code_postal: string; siren: string; configuration: Record<string, unknown> }>(
        `UPDATE tenants
         SET nom = COALESCE($2, nom), configuration = configuration || $3::jsonb
         WHERE id = $1
         RETURNING nom, code_postal, siren, configuration`,
        [req.tenantId, typeof nom === "string" ? nom.trim() : null, JSON.stringify(configuration)],
      );
      if (!rows[0]) return null;
      await client.query(
        `INSERT INTO audit_log (tenant_id, user_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'modification', 'configuration_commune', $1, $3)`,
        [req.tenantId, req.user!.id, { fields: [...Object.keys(configuration), ...(nom ? ["nom"] : [])] }],
      );
      return rows[0];
    });
    if (!updated) {
      res.status(404).json({ data: null, success: false, error: "Collectivité introuvable." });
      return;
    }
    res.json({ data: { id: req.tenantId, ...updated.configuration, nom: updated.nom, code_postal: updated.code_postal, siren: updated.siren }, success: true });
  } catch (error) {
    console.error("Erreur de sauvegarde de la configuration de la commune :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible d’enregistrer la configuration." });
  }
});

router.post("/users/invitations", requireAuth, requireRole("admin"), async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as { nom?: string; email?: string; role?: string };
  const nom = body.nom?.trim() ?? "";
  const email = body.email?.trim().toLowerCase() ?? "";
  const role = body.role ?? "redacteur";
  if (!nom || nom.length > 160 || !courrielValide(email) || !ROLES.has(role)) {
    res.status(400).json({ data: null, success: false, error: "Nom, adresse courriel et rôle valide sont requis." });
    return;
  }

  const rawToken = creerJeton();
  let invitationUrl: string;
  try { invitationUrl = lienApplication("/invitation", rawToken); }
  catch (error) {
    res.status(503).json({ data: null, success: false, error: error instanceof Error ? error.message : "URL publique non configurée." });
    return;
  }
  let invitationId = "";
  try {
    await withTenantTransaction(req.tenantId!, async (client) => {
      await client.query("SELECT set_config('app.login_email', $1, true)", [email]);
      const { rows: existing } = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE lower(email) = $1 LIMIT 1",
        [email],
      );
      if (existing.length) {
        const conflict = new Error("Un compte existe déjà pour cette adresse.");
        Object.assign(conflict, { status: 409 });
        throw conflict;
      }
      await client.query(
        `UPDATE user_invitations SET revoked_at = now()
         WHERE tenant_id = $1 AND lower(email) = $2 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [req.tenantId, email],
      );
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO user_invitations (tenant_id, email, nom, role, token_hash, expires_at, invited_by)
         VALUES ($1, $2, $3, $4, $5, now() + interval '72 hours', $6) RETURNING id`,
        [req.tenantId, email, nom, role, empreinteJeton(rawToken), req.user!.id],
      );
      invitationId = rows[0]!.id;
      await client.query(
        `INSERT INTO audit_log (tenant_id, user_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'invitation', 'utilisateur', $3, $4)`,
        [req.tenantId, req.user!.id, invitationId, { email, role }],
      );
    });
    let emailQueued = false;
    try {
      await envoyerCourriel({
        to: email,
        subject: "Invitation à rejoindre Actes360",
        text: `Bonjour ${nom},\n\nVous êtes invité(e) à rejoindre Actes360. Ouvrez ce lien pour choisir votre mot de passe (valable 72 heures) :\n${invitationUrl}\n\nSi vous n’attendiez pas cette invitation, ignorez ce message.`,
      });
      emailQueued = true;
    } catch (error) {
      console.warn("Invitation créée, mais relais mail indisponible :", error instanceof Error ? error.message : "erreur inconnue");
    }
    res.status(201).json({ data: { id: invitationId, nom, email, role, invitation_url: invitationUrl, email_queued: emailQueued }, success: true });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 409) {
      res.status(409).json({ data: null, success: false, error: (error as Error).message });
      return;
    }
    console.error("Erreur de création d'invitation :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de créer l’invitation." });
  }
});

router.delete("/invitations/:id", requireAuth, requireRole("admin"), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { rowCount } = await tenantQuery(
      req.tenantId!,
      `UPDATE user_invitations SET revoked_at = now()
       WHERE tenant_id = $1 AND id = $2 AND accepted_at IS NULL AND revoked_at IS NULL`,
      [req.tenantId, req.params.id],
    );
    if (!rowCount) {
      res.status(404).json({ data: null, success: false, error: "Invitation introuvable." });
      return;
    }
    res.json({ data: null, success: true });
  } catch (error) {
    console.error("Erreur de révocation d'invitation :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de révoquer l’invitation." });
  }
});

router.patch("/users/:id", requireAuth, requireRole("admin"), async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as { role?: string; actif?: boolean };
  if ((body.role !== undefined && !ROLES.has(body.role)) || (body.actif !== undefined && typeof body.actif !== "boolean")) {
    res.status(400).json({ data: null, success: false, error: "Rôle ou statut invalide." });
    return;
  }
  try {
    const updated = await withTenantTransaction(req.tenantId!, async (client) => {
      const { rows } = await client.query<{ id: string; role: string; actif: boolean }>(
        "SELECT id, role, actif FROM users WHERE tenant_id = $1 AND id = $2 FOR UPDATE",
        [req.tenantId, req.params.id],
      );
      const current = rows[0];
      if (!current) return null;
      const nextRole = body.role ?? current.role;
      const nextActive = body.actif ?? current.actif;
      if (current.id === req.user!.id && (nextRole !== "admin" || !nextActive)) {
        const conflict = new Error("Vous ne pouvez pas retirer votre propre accès administrateur.");
        Object.assign(conflict, { status: 409 });
        throw conflict;
      }
      if (current.role === "admin" && current.actif && (nextRole !== "admin" || !nextActive)) {
        const { rows: count } = await client.query<{ total: string }>(
          "SELECT count(*)::text AS total FROM users WHERE tenant_id = $1 AND role = 'admin' AND actif = true",
          [req.tenantId],
        );
        if (Number(count[0]?.total ?? 0) <= 1) {
          const conflict = new Error("La commune doit conserver au moins un administrateur actif.");
          Object.assign(conflict, { status: 409 });
          throw conflict;
        }
      }
      const result = await client.query(
        `UPDATE users SET role = $1, actif = $2
         WHERE tenant_id = $3 AND id = $4
         RETURNING id, nom, email, role, actif, derniere_connexion, created_at::date::text AS date_creation`,
        [nextRole, nextActive, req.tenantId, req.params.id],
      );
      return result.rows[0];
    });
    if (!updated) {
      res.status(404).json({ data: null, success: false, error: "Utilisateur introuvable." });
      return;
    }
    res.json({ data: updated, success: true });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 409) {
      res.status(409).json({ data: null, success: false, error: (error as Error).message });
      return;
    }
    console.error("Erreur de mise à jour utilisateur :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de mettre à jour l’utilisateur." });
  }
});

router.post("/users/:id/password-reset", requireAuth, requireRole("admin"), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const rawToken = creerJeton();
    const resetUrl = lienApplication("/mot-de-passe/reinitialiser", rawToken);
    const result = await withTenantTransaction(req.tenantId!, async (client) => {
      const { rows } = await client.query<{ id: string; nom: string; email: string }>(
        "SELECT id, nom, email FROM users WHERE tenant_id = $1 AND id = $2 AND actif = true",
        [req.tenantId, req.params.id],
      );
      const user = rows[0];
      if (!user) return null;
      await client.query(
        "UPDATE password_reset_tokens SET used_at = now() WHERE tenant_id = $1 AND user_id = $2 AND used_at IS NULL",
        [req.tenantId, user.id],
      );
      await client.query(
        `INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
         VALUES ($1, $2, $3, now() + interval '45 minutes')`,
        [req.tenantId, user.id, empreinteJeton(rawToken)],
      );
      return user;
    });
    if (!result) {
      res.status(404).json({ data: null, success: false, error: "Utilisateur introuvable." });
      return;
    }
    let emailQueued = false;
    try {
      await envoyerCourriel({
        to: result.email,
        subject: "Réinitialisation du mot de passe Actes360",
        text: `Bonjour ${result.nom},\n\nUn administrateur a demandé la réinitialisation de votre mot de passe. Le lien expire dans 45 minutes :\n${resetUrl}\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.`,
      });
      emailQueued = true;
    } catch (error) {
      console.warn("Lien de réinitialisation créé, mais relais mail indisponible :", error instanceof Error ? error.message : "erreur inconnue");
    }
    res.json({ data: { reset_url: resetUrl, email_queued: emailQueued }, success: true });
  } catch (error) {
    console.error("Erreur de réinitialisation :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de préparer la réinitialisation." });
  }
});

export default router;
