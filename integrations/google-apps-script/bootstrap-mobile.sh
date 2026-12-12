#!/usr/bin/env bash
set -euo pipefail

REPO="ciba1000dias-lab/hpjrm-portal-pacientes"
TITLE="HPJRM Gmail Relay"

if ! command -v gh >/dev/null 2>&1; then
  echo "GitHub CLI (gh) no está disponible en este entorno."
  exit 1
fi
if ! gh auth status >/dev/null 2>&1; then
  echo "La terminal no está autenticada en GitHub. Inicia sesión con gh auth login."
  exit 1
fi

if command -v nvm >/dev/null 2>&1; then
  nvm install 22
  nvm use 22
fi
node -e 'if(Number(process.versions.node.split(".")[0])<22){console.error("Se requiere Node.js 22 o superior.");process.exit(1)}'
npm install --global @google/clasp

echo
echo "PASO 1/3: autoriza clasp con la cuenta institucional docenciahpjrm@gmail.com."
echo "Abre el enlace que aparecerá, inicia sesión y pega el código de autorización en esta terminal."
clasp login --no-localhost

echo
echo "PASO 2/3: creando el proyecto Apps Script vacío..."
if [ -f .clasp.json ]; then
  echo "Ya existe .clasp.json. No se creará otro proyecto para evitar duplicados."
  exit 1
fi
cp integrations/google-apps-script/appsscript.json "/tmp/hpjrm-appsscript.json"
clasp create-script --title "$TITLE" --type standalone --rootDir integrations/google-apps-script
cp "/tmp/hpjrm-appsscript.json" integrations/google-apps-script/appsscript.json

echo
echo "Ahora se solicitará la autorización específica de Gmail y de identidad de cuenta."
clasp login --no-localhost --use-project-scopes --include-clasp-scopes

SCRIPT_ID="$(node -e 'const c=require("./.clasp.json"); if(!c.scriptId) process.exit(2); process.stdout.write(c.scriptId)')"

echo
echo "PASO 3/3: guardando credenciales como secretos privados del repositorio..."
gh secret set CLASP_CREDENTIALS < "$HOME/.clasprc.json"
gh secret set GAS_SCRIPT_ID --body "$SCRIPT_ID"

echo
echo "Configuración inicial completada. No se mostró ni se imprimió el token."
echo "ID del proyecto creado y guardado como secreto GAS_SCRIPT_ID."
echo "Ya puedes abrir Actions > Deploy Gmail relay > Run workflow."
