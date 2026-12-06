#!/bin/sh
# Assemble all source, validate classic scripts, and atomically write versioned/CSP delivery.
set -eu
cd "$(dirname "$0")"
# 継ぎ足し（共通化した式の書き足し・同じ形の関数・大きいファイルの肥大）を配信物を作る前に止める。CIは配信を止めないため。
node --test --test-reporter=dot test-reuse-ratchet.mjs
node tools/build-index.mjs
python3 tools/build-overlap-products.py
