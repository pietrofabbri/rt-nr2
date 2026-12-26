#!/usr/bin/env bash
# Scarica i caratteri del sito in src/assets/fonts, così li serve il nostro sito e non Google. Usato dalle Action.
set -euo pipefail
D="$(cd "$(dirname "$0")/.." && pwd)/src/assets/fonts"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$D"
cd "$T"
npm init -y >/dev/null
npm i --ignore-scripts @fontsource/libre-caslon-display @fontsource/alegreya-sans @fontsource/averia-serif-libre @fontsource/caveat >/dev/null
cp node_modules/@fontsource/libre-caslon-display/files/libre-caslon-display-latin-400-normal.woff2 "$D/caslon.woff2"
for v in 400-normal 400-italic 700-normal; do cp "node_modules/@fontsource/alegreya-sans/files/alegreya-sans-latin-$v.woff2" "$D/alegreya-$v.woff2"; done
cp node_modules/@fontsource/averia-serif-libre/files/averia-serif-libre-latin-700-normal.woff2 "$D/averia-700.woff2"
cp node_modules/@fontsource/caveat/files/caveat-latin-700-normal.woff2 "$D/caveat-700.woff2"
ls -la "$D"
