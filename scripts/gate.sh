#!/usr/bin/env bash
# The free gate. Run before every commit (AGENTS.md "Gates").
set -euo pipefail
cd "$(dirname "$0")/.."
python3 scripts/boundary_check.py
node --test "server/test/*.test.mjs"
# Add as they appear: pytest -q (fails on zero tests), npm run lint, npm run build
