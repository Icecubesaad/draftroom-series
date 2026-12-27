#!/usr/bin/env bash
# Draftroom local checks. Run from the project root with: bash run-checks.sh
set -euo pipefail
cd "$(dirname "$0")"

echo "== syntax checks =="
node --check engine.js
node --check fixtures.js
node --check app.js

echo "== engine acceptance checks =="
node tests/engine.test.cjs

echo "== python dataset validator =="
python3 tools/validate_dataset.py data/training_example.json data/sample_pool.json

echo "== python unit tests =="
python3 -m unittest discover -s tests -v

echo
echo "All automated checks passed. Browser pixels and the JetBrains pass still need the local checklist."
