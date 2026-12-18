#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Lancer ce script avec sudo : sudo bash ops/yunohost/create-platform-admin.sh" >&2
  exit 1
fi

readonly APP_NAME="actes360"
readonly APP_DIR="/opt/actes360"
readonly ENV_FILE="/etc/actes360/actes360.env"
readonly NODE_BIN_DIR="/opt/node-actes360/bin"

if [[ ! -d "${APP_DIR}" || ! -f "${ENV_FILE}" ]]; then
  echo "Actes360 n'est pas installé dans le chemin attendu. Aucune modification effectuée." >&2
  exit 1
fi

read -r -p "Nom de l'opérateur plateforme : " PLATFORM_NAME
read -r -p "Adresse e-mail de connexion : " PLATFORM_EMAIL
read -r -s -p "Mot de passe (16 caractères minimum) : " PLATFORM_PASSWORD
echo
read -r -s -p "Confirmer le mot de passe : " PLATFORM_PASSWORD_CONFIRM
echo

if [[ -z "${PLATFORM_NAME}" || ${#PLATFORM_NAME} -gt 160 || ! "${PLATFORM_EMAIL}" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ || ${#PLATFORM_PASSWORD} -lt 16 || ${#PLATFORM_PASSWORD} -gt 128 || "${PLATFORM_PASSWORD}" != "${PLATFORM_PASSWORD_CONFIRM}" ]]; then
  echo "Informations invalides. Aucun compte n'a été créé." >&2
  exit 1
fi

set -a
source "${ENV_FILE}"
set +a
cd "${APP_DIR}"

runuser -u "${APP_NAME}" -- env \
  DATABASE_URL="${DATABASE_URL}" \
  PLATFORM_ADMIN_NAME="${PLATFORM_NAME}" \
  PLATFORM_ADMIN_EMAIL="${PLATFORM_EMAIL}" \
  PLATFORM_ADMIN_PASSWORD="${PLATFORM_PASSWORD}" \
  "${NODE_BIN_DIR}/node" --input-type=module - <<'NODE'
import bcrypt from "bcryptjs";
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  const hash = await bcrypt.hash(process.env.PLATFORM_ADMIN_PASSWORD, 12);
  await pool.query(
    `INSERT INTO platform_admins (nom, email, password_hash)
     VALUES ($1, lower($2), $3)
     ON CONFLICT (email) DO UPDATE SET nom = EXCLUDED.nom, password_hash = EXCLUDED.password_hash, actif = true`,
    [process.env.PLATFORM_ADMIN_NAME.trim(), process.env.PLATFORM_ADMIN_EMAIL.trim(), hash],
  );
  console.log("Compte opérateur plateforme créé ou mot de passe renouvelé.");
} finally {
  await pool.end();
}
NODE

unset PLATFORM_PASSWORD PLATFORM_PASSWORD_CONFIRM
echo "Connexion : https://actes360.ignis-nova.nohost.me/platform/login"
