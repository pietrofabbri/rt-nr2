#!/usr/bin/env bash
# Scarica i caratteri del sito in src/assets/fonts, così li serve il nostro sito e non Google. Usato dalle Action.
set -euo pipefail
D="$(cd "$(dirname "$0")/.." && pwd)/src/assets/fonts"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$D"
cd "$T"
npm init -y >/dev/null
npm i --ignore-scripts @fontsource/libre-caslon-display @fontsource-variable/hanken-grotesk @fontsource-variable/bricolage-grotesque >/dev/null
cp node_modules/@fontsource/libre-caslon-display/files/libre-caslon-display-latin-400-normal.woff2 "$D/caslon.woff2"
cp node_modules/@fontsource-variable/hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2 "$D/hanken.woff2"
F=node_modules/@fontsource-variable/bricolage-grotesque/files
B="$(ls "$F" | grep -E '^bricolage-grotesque-latin-(wght|standard|full)-normal\.woff2$' | head -1)"
cp "$F/$B" "$D/bricolage.woff2"
ls -la "$D"
