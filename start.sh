#!/usr/bin/env bash
# NEON SNAKE .io launcher (macOS / Linux)
cd "$(dirname "$0")" || exit 1

echo ""
echo "  ============================================"
echo "     NEON SNAKE .io  -  starting server..."
echo "  ============================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "  [!] Node.js is not installed."
  echo "      Install it from https://nodejs.org then run this again."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "  First run: installing dependencies (needs internet, one time only)..."
  npm install || { echo "  [!] npm install failed."; exit 1; }
fi

echo "  Starting server on http://localhost:3000"
node server.js
