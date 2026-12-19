#!/usr/bin/env bash
set -Eeuo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Lancer ce script avec sudo : sudo bash ops/yunohost/update-actes360.sh" >&2
  exit 1
fi

readonly APP_NAME="actes360"
readonly APP_DIR="/opt/actes360"
readonly SOURCE_URL="https://github.com/Nicolas53200/Arr-t-s-espace-public.git"
readonly SOURCE_BRANCH="feat/commune-access-management"
readonly NODE_BIN_DIR="/opt/node-actes360/bin"
readonly PUBLIC_APP_URL="https://actes360.ignis-nova.nohost.me"

if [[ ! -d "${APP_DIR}/.git" || ! -f /etc/actes360/actes360.env || ! -f /etc/systemd/system/actes360.service ]]; then
  echo "Actes360 ne semble pas installé complètement. Aucun changement effectué." >&2
  exit 1
fi

if [[ "$(git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" remote get-url origin)" != "${SOURCE_URL}" ]]; then
  echo "Le dépôt configuré dans ${APP_DIR} n'est pas le dépôt Actes360 attendu. Arrêt sans modification." >&2
  exit 1
fi

if [[ -n "$(git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" status --porcelain --untracked-files=no)" ]]; then
  echo "Le dépôt contient des modifications locales. Elles doivent être examinées avant la mise à jour." >&2
  exit 1
fi

if ! grep -Eq '^PUBLIC_APP_URL=https?://[^[:space:]]+

git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" fetch --depth 1 origin "${SOURCE_BRANCH}"
git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" checkout -B "${SOURCE_BRANCH}" FETCH_HEAD
chown -R "${APP_NAME}:${APP_NAME}" "${APP_DIR}"
runuser -u "${APP_NAME}" -- env PATH="${NODE_BIN_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" npm --prefix "${APP_DIR}" ci
runuser -u "${APP_NAME}" -- env PATH="${NODE_BIN_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" VITE_USE_MOCK=false VITE_API_URL=/api npm --prefix "${APP_DIR}" run build
systemctl restart actes360.service

for attempt in {1..30}; do
  if curl --fail --silent http://127.0.0.1:3001/api/health >/dev/null; then
    curl --fail --silent http://127.0.0.1:3001/api/health
    echo
    echo "Mise à jour Actes360 terminée."
    exit 0
  fi
  sleep 2
done

echo "Le service a été mis à jour mais son contrôle de santé échoue. Vérifier : journalctl -u actes360.service -n 100" >&2
exit 1
 /etc/actes360/actes360.env; then
  if grep -q '^PUBLIC_APP_URL=' /etc/actes360/actes360.env; then
    sed -i "s|^PUBLIC_APP_URL=.*$|PUBLIC_APP_URL=${PUBLIC_APP_URL}|" /etc/actes360/actes360.env
  else
    printf '\nPUBLIC_APP_URL=%s\n' "${PUBLIC_APP_URL}" >> /etc/actes360/actes360.env
  fi
fi

git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" fetch --depth 1 origin "${SOURCE_BRANCH}"
git -c safe.directory="${APP_DIR}" -C "${APP_DIR}" checkout -B "${SOURCE_BRANCH}" FETCH_HEAD
chown -R "${APP_NAME}:${APP_NAME}" "${APP_DIR}"
runuser -u "${APP_NAME}" -- env PATH="${NODE_BIN_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" npm --prefix "${APP_DIR}" ci
runuser -u "${APP_NAME}" -- env PATH="${NODE_BIN_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" VITE_USE_MOCK=false VITE_API_URL=/api npm --prefix "${APP_DIR}" run build
systemctl restart actes360.service

for attempt in {1..30}; do
  if curl --fail --silent http://127.0.0.1:3001/api/health >/dev/null; then
    curl --fail --silent http://127.0.0.1:3001/api/health
    echo
    echo "Mise à jour Actes360 terminée."
    exit 0
  fi
  sleep 2
done

echo "Le service a été mis à jour mais son contrôle de santé échoue. Vérifier : journalctl -u actes360.service -n 100" >&2
exit 1
