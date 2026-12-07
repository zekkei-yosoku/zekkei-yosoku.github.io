#!/bin/sh
# Assemble all source, validate classic scripts, and atomically write versioned/CSP delivery.
set -eu
cd "$(dirname "$0")"
node tools/build-index.mjs
# 継ぎ足し（共通化した式の書き足し・同じ形の関数・大きいファイルの肥大）を版の付与と計算本体の生成より前に止める。CIは配信を止めないため。
# 計算本体の範囲を組み立て直後の index.html から読むので build-index のあとに置く。
node --test --test-reporter=dot test-reuse-ratchet.mjs
python3 tools/build-overlap-products.py
