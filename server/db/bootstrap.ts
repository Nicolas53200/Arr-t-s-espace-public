import bcrypt from "bcryptjs";
import { getPool } from "./pool.js";

const REQUIRED_BOOTSTRAP_VALUES = [
  "BOOTSTRAP_TENANT_NAME",
  "BOOTSTRAP_TENANT_POSTAL_CODE",
  "BOOTSTRAP_TENANT_SIREN",
  "BOOTSTRAP_ACCESS_CODE",
  "BOOTSTRAP_ADMIN_NAME",
  "BOOTSTRAP_ADMIN_EMAIL",
  "BOOTSTRAP_ADMIN_PASSWORD",
] as const;

export async function createBootstrapAccountIfConfigured(): Promise<void> {
  const configured = REQUIRED_BOOTSTRAP_VALUES.filter((key) => process.env[key]);
  if (configured.length === 0) return;
  if (configured.length !== REQUIRED_BOOTSTRAP_VALUES.length) {
    const missing = REQUIRED_BOOTSTRAP_VALUES.filter((key) => !process.env[key]);
    throw new Error(`Configuration bootstrap incomplète. Variables manquantes : ${missing.join(", ")}`);
  }

  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD!;
  if (password.length < 12) {
    throw new Error("BOOTSTRAP_ADMIN_PASSWORD doit contenir au moins 12 caractères.");
  }
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL!.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("BOOTSTRAP_ADMIN_EMAIL n'est pas une adresse valide.");
  }

  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.login_email', $1, true)", [email]);
    const existing = await client.query<{ id: string }>(
      "SELECT id FROM users WHERE lower(email) = $1 LIMIT 1",
      [email],
    );
    if (existing.rows.length > 0) {
      await client.query("COMMIT");
      return;
    }

    const tenant = await client.query<{ id: string }>(
      `INSERT INTO tenants (nom, code_postal, siren, code_acces, actif)
       VALUES ($1, $2, $3, upper($4), true)
       RETURNING id`,
      [
        process.env.BOOTSTRAP_TENANT_NAME!.trim(),
        process.env.BOOTSTRAP_TENANT_POSTAL_CODE!.trim(),
        process.env.BOOTSTRAP_TENANT_SIREN!.trim(),
        process.env.BOOTSTRAP_ACCESS_CODE!.trim(),
      ],
    );
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenant.rows[0]!.id]);
    const passwordHash = await bcrypt.hash(password, 12);
    await client.query(
      `INSERT INTO users (tenant_id, nom, email, password_hash, role, actif)
       VALUES ($1, $2, $3, $4, 'admin', true)`,
      [tenant.rows[0]!.id, process.env.BOOTSTRAP_ADMIN_NAME!.trim(), email, passwordHash],
    );
    await client.query("COMMIT");
    console.info("Compte administrateur bootstrap créé pour le tenant configuré.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Crée l'opérateur plateforme une seule fois lorsqu'il est explicitement configuré côté serveur. */
export async function createBootstrapPlatformAdminIfConfigured(): Promise<void> {
  const name = process.env.BOOTSTRAP_PLATFORM_ADMIN_NAME?.trim();
  const email = process.env.BOOTSTRAP_PLATFORM_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_PLATFORM_ADMIN_PASSWORD;
  if (!name && !email && !password) return;
  if (!name || !email || !password) {
    throw new Error("Configuration opérateur incomplète : nom, email et mot de passe doivent être renseignés ensemble.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 16) {
    throw new Error("Compte opérateur invalide : email valide et mot de passe d'au moins 16 caractères requis.");
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await getPool().query(
    `INSERT INTO platform_admins (nom, email, password_hash)
     VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING`,
    [name, email, passwordHash],
  );
}
