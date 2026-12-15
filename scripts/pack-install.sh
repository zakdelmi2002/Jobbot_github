#!/usr/bin/env bash
# Run from a trusted checkout. Deliberately exclude credentials, config, samples and history.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
out="$PWD/JobBot-install.zip"
if [[ -e "$out" || -L "$out" ]]; then echo "Déplace le ZIP existant avant de recommencer." >&2; exit 1; fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/JobBot"/{src,docs/operations,scripts,templates}
for name in worker index preferences preferences-ui offer-checks employer-review launch-guards records analytics apply-queue ats ats-review search-strategy volume muse-week chapters domains file-links google-security installation-config installation-time pwa tour ui-app v512 friends friends-ui; do
  if [[ $name == friends* && ! -e src/$name.js ]]; then continue; fi
  cp "src/$name.js" "$tmp/JobBot/src/"
done
cp schema-generic.sql schema-operations.sql wrangler.toml.example "$tmp/JobBot/"
cp scripts/{muse-passes,setup-muse-ai,message-muse,pass-audit,prelaunch}.mjs "$tmp/JobBot/scripts/"
cp docs/{INSTALLER-JOBBOT,MANUEL-JOBBOT,PASSES-MUSE,VERIFICATION}.md "$tmp/JobBot/docs/"
cp docs/{ACCES-API,ONBOARDING,SOURCES,INTEGRATION,PRELANCEMENT,ACCORD-MUSE,CONDUITE-MUSE,MESSAGES-MUSE,REPONSES-MUSE,AMIS,PLAN-IA-CLOUDFLARE,SOURCES-OFFRES}.md "$tmp/JobBot/docs/"
cp docs/{DAILY-CHECKLIST,SHEET}.md "$tmp/JobBot/docs/"
cp -r docs/passes "$tmp/JobBot/docs/"
cp docs/operations/{ACCES-API,ACCORD-MUSE,CONDUITE-MUSE,MESSAGES-MUSE,REPONSES-MUSE,ONBOARDING,SOURCES,INTEGRATION,VERIFICATION}.md "$tmp/JobBot/docs/operations/"
cp templates/CV.md templates/LETTRE.md templates/pilot-prelaunch.json "$tmp/JobBot/templates/"
(cd "$tmp" && zip -q -r "$out" JobBot)
