import { Router } from "express";
import type { Response } from "express";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import type { AuthenticatedRequest } from "../types.js";
import { requireAuth, requirePlatformAdmin, signToken } from "../middleware/auth.js";
import { getPool } from "../db/pool.js";
import { creerJeton, courrielValide, empreinteJeton, lienApplication } from "../services/access-tokens.js";
import { envoyerCourriel } from "../services/mailer.js";
import { synchroniserTextesNationaux } from "../services/national-texts.js";

const router = Router();

router.post("/auth/login", async (req: AuthenticatedRequest, res: Response) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email?.trim() || !password) {
    res.status(400).json({ data: null, success: false, error: "Identifiant et mot de passe requis." });
    return;
  }
  try {
    const normalizedEmail = email.trim().toLowerCase();
    const { rows } = await getPool().query<{ id: string; nom: string; email: string; password_hash: string }>(
      "SELECT id, nom, email, password_hash FROM platform_admins WHERE lower(email) = $1 AND actif = true LIMIT 1",
      [normalizedEmail],
    );
    const admin = rows[0];
    if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
      res.status(401).json({ data: null, success: false, error: "Identifiants incorrects." });
      return;
    }
    await getPool().query("UPDATE platform_admins SET derniere_connexion = now() WHERE id = $1", [admin.id]);
    const token = signToken({ id: admin.id, nom: admin.nom, email: admin.email, role: "admin", tenant_id: "", scope: "platform" });
    res.json({ data: { token, user: { id: admin.id, nom: admin.nom, email: admin.email, scope: "platform" } }, success: true });
  } catch (error) {
    console.error("Erreur de connexion opérateur :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de se connecter." });
  }
});

// Login remains public; protect all following platform endpoints.
router.use(requireAuth);

router.post("/national-texts/sync", requirePlatformAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await synchroniserTextesNationaux();
    res.json({ data: result, success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur de synchronisation.";
    const status = message.includes("absents") ? 503 : 502;
    res.status(status).json({ data: null, success: false, error: message });
  }
});

router.get("/tenants", requirePlatformAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const { rows } = await getPool().query(
      `SELECT t.id, t.nom, t.code_postal, t.siren, t.code_acces, t.actif, t.created_at,
              (SELECT count(*)::int FROM users u WHERE u.tenant_id = t.id) AS utilisateurs,
              COALESCE(a.nom, i.nom) AS admin_nom, COALESCE(a.email, i.email) AS admin_email
       FROM tenants t
       LEFT JOIN LATERAL (
         SELECT u.nom, u.email FROM users u
         WHERE u.tenant_id = t.id AND u.role = 'admin' AND u.actif = true
         ORDER BY u.created_at ASC LIMIT 1
       ) a ON true
       LEFT JOIN LATERAL (
         SELECT inv.nom, inv.email FROM user_invitations inv
         WHERE inv.tenant_id = t.id AND inv.role = 'admin'
           AND inv.accepted_at IS NULL AND inv.revoked_at IS NULL AND inv.expires_at > now()
         ORDER BY inv.created_at DESC LIMIT 1
       ) i ON a.email IS NULL
       ORDER BY t.nom`,
    );
    res.json({ data: rows, success: true });
  } catch (error) {
    console.error("Erreur de lecture des communes :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de charger les communes." });
  }
});

router.patch("/tenants/:id", requirePlatformAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as { nom?: string; code_postal?: string; siren?: string; admin_nom?: string; admin_email?: string };
  const nom = body.nom?.trim() ?? "";
  const codePostal = body.code_postal?.trim() ?? "";
  const siren = body.siren?.replace(/\s/g, "") ?? "";
  const adminNom = body.admin_nom?.trim() ?? "";
  const adminEmail = body.admin_email?.trim().toLowerCase() ?? "";
  if (!nom || nom.length > 180 || !/^\d{5}$/.test(codePostal) || !/^\d{9}$/.test(siren) ||
      !adminNom || adminNom.length > 160 || !courrielValide(adminEmail)) {
    res.status(400).json({ data: null, success: false, error: "Vérifie le nom, le code postal, le SIREN et les coordonnées de l’administrateur." });
    return;
  }

  const client = await getPool().connect();
  let invitationUrl: string | null = null;
  let invitationEmail = adminEmail;
  let invitationNom = adminNom;
  let codeAcces = "";
  let updated: Record<string, unknown> | null = null;
  try {
    await client.query("BEGIN");
    const tenantResult = await client.query<{ id: string; nom: string; code_postal: string; siren: string; code_acces: string; actif: boolean }>(
      "SELECT id, nom, code_postal, siren, code_acces, actif FROM tenants WHERE id=$1 FOR UPDATE",
      [req.params.id],
    );
    const tenant = tenantResult.rows[0];
    if (!tenant) {
      await client.query("ROLLBACK");
      res.status(404).json({ data: null, success: false, error: "Commune introuvable." });
      return;
    }
    codeAcces = tenant.code_acces;
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant.id]);
    const adminResult = await client.query<{ id: string; nom: string; email: string }>(
      `SELECT id, nom, email FROM users
       WHERE tenant_id=$1 AND role='admin' AND actif=true
       ORDER BY created_at ASC LIMIT 1 FOR UPDATE`,
      [tenant.id],
    );
    const admin = adminResult.rows[0];
    const collision = await client.query<{ id: string }>(
      "SELECT id FROM users WHERE lower(email)=$1 AND ($2::uuid IS NULL OR id<>$2::uuid) LIMIT 1",
      [adminEmail, admin?.id ?? null],
    );
    if (collision.rows.length) {
      await client.query("ROLLBACK");
      res.status(409).json({ data: null, success: false, error: "Cette adresse est déjà utilisée par un autre compte." });
      return;
    }

    if (admin) {
      await client.query("UPDATE users SET nom=$1, email=$2 WHERE tenant_id=$3 AND id=$4", [adminNom, adminEmail, tenant.id, admin.id]);
    } else {
      const pendingResult = await client.query<{ id: string; nom: string; email: string }>(
        `SELECT id, nom, email FROM user_invitations
         WHERE tenant_id=$1 AND role='admin' AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
         ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [tenant.id],
      );
      const pending = pendingResult.rows[0];
      // Reissuing by saving unchanged admin details lets the platform
      // super-admin recover an invitation link if mail delivery failed.
      const rawToken = creerJeton();
      invitationUrl = lienApplication("/invitation", rawToken);
      if (pending) {
        await client.query(
          `UPDATE user_invitations SET nom=$1, email=$2, token_hash=$3,
             expires_at=now() + interval '72 hours', created_at=now()
           WHERE tenant_id=$4 AND id=$5`,
          [adminNom, adminEmail, empreinteJeton(rawToken), tenant.id, pending.id],
        );
      } else {
        await client.query(
          `INSERT INTO user_invitations (tenant_id, email, nom, role, token_hash, expires_at, invited_by)
           VALUES ($1, $2, $3, 'admin', $4, now() + interval '72 hours', $5)`,
          [tenant.id, adminEmail, adminNom, empreinteJeton(rawToken), req.user!.id],
        );
      }
    }
    await client.query(
      "UPDATE tenants SET nom=$1, code_postal=$2, siren=$3 WHERE id=$4",
      [nom, codePostal, siren, tenant.id],
    );
    updated = { id: tenant.id, nom, code_postal: codePostal, siren, code_acces: tenant.code_acces, actif: tenant.actif, admin_nom: adminNom, admin_email: adminEmail };
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    const pgError = error as { code?: string };
    if (pgError.code === "23505") {
      res.status(409).json({ data: null, success: false, error: "Le SIREN ou le courriel existe déjà." });
      return;
    }
    console.error("Erreur de modification de commune :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de modifier la commune." });
    return;
  } finally {
    client.release();
  }

  let emailQueued = false;
  if (invitationUrl) {
    try {
      await envoyerCourriel({
        to: invitationEmail,
        subject: `Accès administrateur Actes360 — ${String(updated?.nom ?? "")}`,
        text: `Bonjour ${invitationNom},\n\nVos informations administrateur pour la commune ${String(updated?.nom ?? "")} ont été mises à jour. Définissez votre mot de passe via ce lien, valable 72 heures :\n${invitationUrl}\n\nCode de commune : ${codeAcces}`,
      });
      emailQueued = true;
    } catch (error) {
      console.warn("Mise à jour de commune, mais relais mail indisponible :", error instanceof Error ? error.message : "erreur inconnue");
    }
  }
  res.json({ data: { ...updated, invitation_url: invitationUrl, email_queued: emailQueued }, success: true });
});

router.post("/tenants/:id/admin-password-reset", requirePlatformAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const client = await getPool().connect();
  let resetUrl = "";
  let admin: { id: string; nom: string; email: string } | undefined;
  try {
    await client.query("BEGIN");
    const tenantResult = await client.query<{ id: string; nom: string }>(
      "SELECT id, nom FROM tenants WHERE id=$1 FOR UPDATE",
      [req.params.id],
    );
    const tenant = tenantResult.rows[0];
    if (!tenant) {
      await client.query("ROLLBACK");
      res.status(404).json({ data: null, success: false, error: "Commune introuvable." });
      return;
    }
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant.id]);
    const adminResult = await client.query<{ id: string; nom: string; email: string }>(
      `SELECT id, nom, email FROM users
       WHERE tenant_id=$1 AND role='admin' AND actif=true
       ORDER BY created_at ASC LIMIT 1 FOR UPDATE`,
      [tenant.id],
    );
    admin = adminResult.rows[0];
    if (!admin) {
      await client.query("ROLLBACK");
      res.status(409).json({ data: null, success: false, error: "Aucun compte administrateur actif pour cette commune. Utilise son invitation pour activer le compte." });
      return;
    }
    const rawToken = creerJeton();
    resetUrl = lienApplication("/mot-de-passe/reinitialiser", rawToken);
    await client.query(
      "UPDATE password_reset_tokens SET used_at=now() WHERE tenant_id=$1 AND user_id=$2 AND used_at IS NULL",
      [tenant.id, admin.id],
    );
    await client.query(
      `INSERT INTO password_reset_tokens (tenant_id, user_id, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + interval '45 minutes')`,
      [tenant.id, admin.id, empreinteJeton(rawToken)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Erreur de préparation du lien de réinitialisation administrateur :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de créer le lien de réinitialisation." });
    return;
  } finally {
    client.release();
  }

  let emailQueued = false;
  try {
    await envoyerCourriel({
      to: admin!.email,
      subject: "Réinitialisation du mot de passe Actes360",
      text: `Bonjour ${admin!.nom},\n\nUtilisez ce lien dans les 45 prochaines minutes pour choisir un nouveau mot de passe :\n${resetUrl}\n\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.`,
    });
    emailQueued = true;
  } catch (error) {
    console.warn("Courriel de réinitialisation non envoyé :", error instanceof Error ? error.message : "erreur inconnue");
  }
  res.json({ data: { email: admin!.email, reset_url: resetUrl, email_queued: emailQueued }, success: true });
});

router.delete("/tenants/:id", requirePlatformAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const confirmation = (req.body as { nom_confirmation?: string } | undefined)?.nom_confirmation?.trim();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ id: string; nom: string }>(
      "SELECT id, nom FROM tenants WHERE id=$1 FOR UPDATE",
      [req.params.id],
    );
    const tenant = rows[0];
    if (!tenant) {
      await client.query("ROLLBACK");
      res.status(404).json({ data: null, success: false, error: "Commune introuvable." });
      return;
    }
    if (confirmation !== tenant.nom) {
      await client.query("ROLLBACK");
      res.status(400).json({ data: null, success: false, error: "Saisis le nom exact de la commune pour confirmer sa suppression." });
      return;
    }
    const signed = await client.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM arretes
         WHERE tenant_id=$1 AND (signature_snapshot IS NOT NULL OR statut IN ('publie','modifie','abroge'))
       ) AS exists`,
      [tenant.id],
    );
    if (signed.rows[0]?.exists) {
      await client.query("ROLLBACK");
      res.status(409).json({ data: null, success: false, error: "Suppression refusée : cette commune possède des arrêtés publiés, signés ou archivés. Elle peut être suspendue pour couper les accès." });
      return;
    }
    await client.query("DELETE FROM tenants WHERE id=$1", [tenant.id]);
    await client.query("COMMIT");
    res.json({ data: { id: tenant.id, deleted: true }, success: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    console.error("Erreur de suppression de commune :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de supprimer la commune." });
  } finally {
    client.release();
  }
});

router.post("/tenants", requirePlatformAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as { nom?: string; code_postal?: string; siren?: string; admin_nom?: string; admin_email?: string };
  const nom = body.nom?.trim() ?? "";
  const codePostal = body.code_postal?.trim() ?? "";
  const siren = body.siren?.trim() ?? "";
  const adminNom = body.admin_nom?.trim() ?? "";
  const adminEmail = body.admin_email?.trim().toLowerCase() ?? "";
  if (!nom || nom.length > 180 || !/^\d{5}$/.test(codePostal) || !/^\d{9}$/.test(siren) || !adminNom || adminNom.length > 160 || !courrielValide(adminEmail)) {
    res.status(400).json({ data: null, success: false, error: "Nom, code postal, SIREN et coordonnées de l’administrateur sont requis." });
    return;
  }

  const accessCode = `ACTES360-${randomBytes(4).toString("hex").toUpperCase()}`;
  const rawToken = creerJeton();
  let invitationUrl: string;
  try { invitationUrl = lienApplication("/invitation", rawToken); }
  catch (error) {
    res.status(503).json({ data: null, success: false, error: error instanceof Error ? error.message : "URL publique non configurée." });
    return;
  }
  const pool = getPool();
  const client = await pool.connect();
  let tenantId = "";
  try {
    await client.query("BEGIN");
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO tenants (nom, code_postal, siren, code_acces, actif)
       VALUES ($1, $2, $3, $4, true) RETURNING id`,
      [nom, codePostal, siren, accessCode],
    );
    tenantId = inserted.rows[0]!.id;
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    await client.query("SELECT set_config('app.login_email', $1, true)", [adminEmail]);
    const existing = await client.query<{ id: string }>("SELECT id FROM users WHERE lower(email) = $1 LIMIT 1", [adminEmail]);
    if (existing.rows.length) {
      await client.query("ROLLBACK");
      res.status(409).json({ data: null, success: false, error: "Cette adresse courriel possède déjà un compte. Utilise une adresse différente pour cette commune." });
      return;
    }
    await client.query(
      `INSERT INTO user_invitations (tenant_id, email, nom, role, token_hash, expires_at, invited_by)
       VALUES ($1, $2, $3, 'admin', $4, now() + interval '72 hours', $5)`,
      [tenantId, adminEmail, adminNom, empreinteJeton(rawToken), req.user!.id],
    );
    await client.query(
      `INSERT INTO audit_log (tenant_id, user_id, action, entity_type, details)
       VALUES ($1, NULL, 'creation_commune', 'tenant', $2)`,
      [tenantId, { created_by_platform_admin: req.user!.id, admin_email: adminEmail }],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    const pgError = error as { code?: string };
    if (pgError.code === "23505") {
      res.status(409).json({ data: null, success: false, error: "Le SIREN ou le code d’accès existe déjà." });
      return;
    }
    console.error("Erreur de création de commune :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de créer la commune." });
    return;
  } finally {
    client.release();
  }

  let emailQueued = false;
  try {
    await envoyerCourriel({
      to: adminEmail,
      subject: `Accès Actes360 — ${nom}`,
      text: `Bonjour ${adminNom},\n\nLa commune ${nom} est prête sur Actes360. Choisissez votre mot de passe via ce lien, valable 72 heures :\n${invitationUrl}\n\nCode de commune : ${accessCode}\n\nCe code permet de repérer la collectivité ; il ne remplace pas votre mot de passe.`,
    });
    emailQueued = true;
  } catch (error) {
    console.warn("Commune créée, mais relais mail indisponible :", error instanceof Error ? error.message : "erreur inconnue");
  }
  res.status(201).json({ data: { id: tenantId, nom, code_postal: codePostal, siren, code_acces: accessCode, admin_email: adminEmail, invitation_url: invitationUrl, email_queued: emailQueued }, success: true });
});

router.patch("/tenants/:id/status", requirePlatformAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const actif = (req.body as { actif?: unknown }).actif;
  if (typeof actif !== "boolean") {
    res.status(400).json({ data: null, success: false, error: "Le statut actif doit être un booléen." });
    return;
  }
  try {
    const { rows } = await getPool().query(
      "UPDATE tenants SET actif = $1 WHERE id = $2 RETURNING id, nom, code_postal, siren, code_acces, actif",
      [actif, req.params.id],
    );
    if (!rows[0]) {
      res.status(404).json({ data: null, success: false, error: "Commune introuvable." });
      return;
    }
    res.json({ data: rows[0], success: true });
  } catch (error) {
    console.error("Erreur de changement de statut de commune :", error);
    res.status(500).json({ data: null, success: false, error: "Impossible de modifier la commune." });
  }
});

export default router;
