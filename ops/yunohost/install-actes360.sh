#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Lancer ce script avec sudo : sudo bash ops/yunohost/install-actes360.sh" >&2
  exit 1
fi

readonly APP_NAME="actes360"
readonly APP_DIR="/opt/actes360"
readonly ENV_DIR="/etc/actes360"
readonly ENV_FILE="${ENV_DIR}/actes360.env"
readonly SERVICE_FILE="/etc/systemd/system/actes360.service"
readonly SOURCE_URL="https://github.com/Nicolas53200/Arr-t-s-espace-public.git"
readonly SOURCE_BRANCH="feat/persistent-backend-postgres"

if [[ -e "${ENV_FILE}" || -e "${SERVICE_FILE}" ]]; then
  echo "Une installation Actes360 est déjà configurée (/etc/actes360 ou son service). Arrêt pour protéger ses données." >&2
  exit 1
fi

# useradd initially created its skeleton in /opt/actes360 on the first attempt.
# Move that empty application-account home aside before cloning into the path.
if [[ -d "${APP_DIR}" ]]; then
  APP_HOME="$(getent passwd "${APP_NAME}" | cut -d: -f6 || true)"
  APP_OWNER="$(stat -c '%U' "${APP_DIR}")"
  if [[ "${APP_HOME}" == "${APP_DIR}" && "${APP_OWNER}" == "${APP_NAME}" ]]; then
    usermod --home /var/lib/actes360 --move-home "${APP_NAME}"
  else
    echo "${APP_DIR} existe déjà et ne correspond pas au répertoire temporaire du compte Actes360. Arrêt sans modification." >&2
    exit 1
  fi
fi

read -r -p "Nom de la commune de test (ex. Château-Gontier-sur-Mayenne) : " TENANT_NAME
read -r -p "Code postal : " TENANT_POSTAL_CODE
read -r -p "SIREN de test (9 chiffres) : " TENANT_SIREN
read -r -p "Nom de l'administrateur : " ADMIN_NAME
read -r -p "Courriel de connexion : " ADMIN_EMAIL
read -r -s -p "Mot de passe administrateur (12 caractères minimum, lettres/chiffres/_/-) : " ADMIN_PASSWORD
echo

if [[ -z "${TENANT_NAME}" || ! "${TENANT_POSTAL_CODE}" =~ ^[0-9]{5}$ || ! "${TENANT_SIREN}" =~ ^[0-9]{9}$ || -z "${ADMIN_NAME}" || ! "${ADMIN_EMAIL}" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ || ${#ADMIN_PASSWORD} -lt 12 || ! "${ADMIN_PASSWORD}" =~ ^[a-zA-Z0-9_-]+$ ]]; then
  echo "Informations invalides. Rien n'a été installé." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y git nodejs npm postgresql postgresql-contrib openssl ca-certificates curl

NODE_MAJOR="$(node -p 'Number(process.versions.node.split(".")[0])')"
if (( NODE_MAJOR < 18 )); then
  echo "Node.js 18 ou plus récent est requis ; version détectée : $(node --version)" >&2
  exit 1
fi

systemctl enable --now postgresql
if ! id "${APP_NAME}" >/dev/null 2>&1; then
  useradd --system --home-dir /var/lib/actes360 --create-home --shell /usr/sbin/nologin "${APP_NAME}"
fi

DB_PASSWORD="$(openssl rand -hex 32)"
ACCESS_CODE="ACTES360-$(openssl rand -hex 4 | tr '[:lower:]' '[:upper:]')"
JWT_SECRET="$(openssl rand -hex 32)"
runuser -u postgres -- psql -v ON_ERROR_STOP=1 \
  -v db_password="${DB_PASSWORD}" <<'SQL'
SELECT format('CREATE ROLE actes360 LOGIN PASSWORD %L', :'db_password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'actes360')\gexec
ALTER ROLE actes360 LOGIN PASSWORD :'db_password';
SELECT 'CREATE DATABASE actes360 OWNER actes360'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'actes360')\gexec
SQL

git clone --depth 1 --branch "${SOURCE_BRANCH}" "${SOURCE_URL}" "${APP_DIR}"
chown -R "${APP_NAME}:${APP_NAME}" "${APP_DIR}"
runuser -u "${APP_NAME}" -- npm --prefix "${APP_DIR}" ci
runuser -u "${APP_NAME}" -- npm --prefix "${APP_DIR}" run build

install -d -o root -g "${APP_NAME}" -m 0750 "${ENV_DIR}"
umask 027
cat >"${ENV_FILE}" <<EOF
NODE_ENV=production
PORT=3001
DB_POOL_MAX=10
DATABASE_URL=postgresql://actes360:${DB_PASSWORD}@127.0.0.1:5432/actes360
JWT_SECRET=${JWT_SECRET}
BOOTSTRAP_TENANT_NAME=${TENANT_NAME}
BOOTSTRAP_TENANT_POSTAL_CODE=${TENANT_POSTAL_CODE}
BOOTSTRAP_TENANT_SIREN=${TENANT_SIREN}
BOOTSTRAP_ACCESS_CODE=${ACCESS_CODE}
BOOTSTRAP_ADMIN_NAME=${ADMIN_NAME}
BOOTSTRAP_ADMIN_EMAIL=${ADMIN_EMAIL}
BOOTSTRAP_ADMIN_PASSWORD=${ADMIN_PASSWORD}
EOF
chown root:"${APP_NAME}" "${ENV_FILE}"
chmod 0640 "${ENV_FILE}"
unset ADMIN_PASSWORD DB_PASSWORD JWT_SECRET

cat >"${SERVICE_FILE}" <<EOF
[Unit]
Description=Actes360 API et interface web
After=network.target postgresql.service
Requires=postgresql.service

[Service]
Type=simple
User=${APP_NAME}
Group=${APP_NAME}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=/usr/bin/npm run server
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=${APP_DIR}

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now actes360.service
for attempt in {1..30}; do
  if curl --fail --silent http://127.0.0.1:3001/api/health >/dev/null; then
    break
  fi
  sleep 2
done
curl --fail --silent http://127.0.0.1:3001/api/health
echo
echo "Actes360 fonctionne en local sur 127.0.0.1:3001. Code d'accès commune : ${ACCESS_CODE}"
echo "Dans YunoHost > Applications, ajouter l'application Redirect en mode reverse proxy vers http://127.0.0.1:3001 sur actes360.ignis-nova.nohost.me."
