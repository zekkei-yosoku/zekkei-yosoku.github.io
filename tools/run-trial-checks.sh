#!/bin/bash
# 本番と trial を公開する前の確認を1回で通す: 単体テスト、生成物の一致、探すの実ブラウザ確認。
# 使い方: python3 tools/serve-checks.py を web で動かし、
#   NODE_PATH=<playwright のある node_modules> OUT=<ログ置き場> tools/run-trial-checks.sh
# SKIP_UNIT=1 で単体を、SKIP_BROWSER=1 で実ブラウザ確認を飛ばす。GitHub では .github/workflows/checks.yml が push のたびに回す。
# 各検査は既定300秒で失敗終了する。長時間検査が必要なら CHECK_TIMEOUT_SECONDS で明示する。
# SHARD=1/3 のように渡すと、実ブラウザ確認を順に配って、その組だけを回す（GitHubで同時に走らせる用）。全部の組で1回ずつ、抜けなく回る。
# LIST=1 で、回す確認の名前だけを出す。
# 失敗した確認があれば終了コード 1。ログは $OUT/<名前>.log。
cd "$(dirname "$0")/.." || exit 2
B=${BASE:-http://127.0.0.1:8992/trial/}; OUT=${OUT:-${TMPDIR:-/tmp}/astronotes-checks}; mkdir -p "$OUT"; failed=0
# 落ちた確認はログの末尾を出す（GitHubでは $OUT が残らない）
n=0; shard=0; shards=1
if [ -n "$SHARD" ]; then
  [[ $SHARD =~ ^([1-9])/([1-9])$ ]] && [ "${BASH_REMATCH[1]}" -le "${BASH_REMATCH[2]}" ] || { echo "SHARD は 1/3 の形で渡す: $SHARD"; exit 2; }
  shard=$((BASH_REMATCH[1]-1)); shards=${BASH_REMATCH[2]}
fi
run(){
  if [ -n "$browser" ]; then n=$((n+1)); [ $(( (n-1) % shards )) -eq $shard ] || return 0; fi
  [ -z "$LIST" ] || { echo "$1"; return 0; }
  name=$1; shift; start=$(date +%s); echo "$name start (timeout ${CHECK_TIMEOUT_SECONDS:-300}s)"
  python3 tools/run-check-command.py "${CHECK_TIMEOUT_SECONDS:-300}" env "$@" > "$OUT/$name.log" 2>&1
  code=$?; echo "$name exit $code $(( $(date +%s)-start ))s"
  [ $code -eq 0 ] || { failed=1; tail -n 30 "$OUT/$name.log" | sed "s/^/  $name| /"; }
}
# API のソース（../public-api か ../api、非公開）と突き合わせる test-access-table は、それが無い場所（GitHub）では回せない。
# test-layout は API との照合1件だけを自分で飛ばすので、どこでも回す（2026-12-20。外していた間に42件ずれていた）
units=(test-*.mjs)
if [ ! -f ../public-api/src/index.js ] && [ ! -f ../api/src/index.js ]; then units=(); for f in test-*.mjs; do case $f in test-access-table.mjs) [ -n "$LIST" ] || echo "skip $f (API のソースが無い)";; *) units+=("$f");; esac; done; fi
if [ -z "$SKIP_UNIT" ]; then run unit node --test "${units[@]}"; fi
run source-check node tools/build-index.mjs --check
run overlap-check python3 tools/build-overlap-products.py --check
run build-check python3 build-preview.py --check
[ -n "$SKIP_BROWSER" ] && exit $failed
browser=1
run sky-events SKY_EVENTS_BASE=$B SKY_EVENTS_OUT="$OUT/sky-events" node tools/test-sky-events.cjs
run overlap-cancellation OVERLAP_CANCEL_BASE=$B node tools/test-overlap-cancellation.cjs
run generic CANDIDATE_GENERIC_BASE=$B CANDIDATE_GENERIC_OUT="$OUT/generic" node tools/test-candidate-generic-runtime.cjs
run recommended CANDIDATE_RECOMMENDED_BASE=$B CANDIDATE_RECOMMENDED_OUT="$OUT/recommended" node tools/test-candidate-recommended-runtime.cjs
run continuation CANDIDATE_BASE=${B}index.html CANDIDATE_OUT="$OUT/continuation" CANDIDATE_WIDTHS=320,390 node tools/check-trial-candidate-continuation.cjs
run composition COMPOSITION_BASE=${B}index.html COMPOSITION_OUT="$OUT/composition" node tools/test-candidate-composition.cjs
run composition-entry COMPOSITION_ENTRY_BASE=${B}index.html COMPOSITION_ENTRY_OUT="$OUT/composition-entry" node tools/test-composition-search-entry.cjs
run composition-layout COMPOSITION_STABILITY_BASE=${B}index.html COMPOSITION_STABILITY_OUT="$OUT/composition-layout" COMPOSITION_STABILITY_WIDTH=320 COMPOSITION_STABILITY_THEME=dark node tools/test-composition-layout-stability.cjs
run workspace CANDIDATE_FLOW_BASE=$B node tools/test-candidate-workspace-flow.cjs
run preview-positions POSITION_NAV_BASE=$B POSITION_NAV_OUT="$OUT/positions" node tools/test-preview-position-navigation.cjs
run hongo-movement HONGO_MOVE_BASE="$B" HONGO_MOVE_OUT="$OUT/hongo-movement" node tools/test-hongo-observer-movement.cjs
run unified node tools/test-candidate-unified-ui.cjs
run recommend-ui OUT="$OUT" node tools/test-candidate-recommend-ui.cjs
run place-context PLACE_CONTEXT_BASE="$B" PLACE_CONTEXT_OUT="$OUT/place-context" node tools/test-place-context-ui.cjs
run search-design SEARCH_DESIGN_BASE=$B node tools/test-explore-search-design.cjs
# 2026-11-26 trial 探すの全画面地図（段階①）: 地図の段・条件帯・カード・円弧・戻り先
run map-stage MAP_STAGE_BASE=$B MAP_STAGE_OUT="$OUT/map-stage" node tools/test-explore-map-stage.cjs
# 2026-11-26 trial（段階②）: 目標物が中心・帯・線・記録の重なり・下部シート
run target-mode TARGET_MODE_BASE=$B TARGET_MODE_OUT="$OUT/target-mode" node tools/test-explore-target-mode.cjs
# 段階④: 8天体×両中心×8画面、初回engine/再試行と実計算の夜間記録。
CHECK_TIMEOUT_SECONDS=${MAP_BODIES_TIMEOUT_SECONDS:-600} run map-bodies MAP_BODIES_BASE=$B MAP_BODIES_OUT="$OUT/map-bodies" node tools/test-explore-map-bodies.cjs
run preview-swipe PREVIEW_SWIPE_BASE=${B}index.html node tools/test-explore-preview-swipe.cjs
run bar-layout BAR_LAYOUT_BASE=${B}index.html BAR_LAYOUT_OUT="$OUT/bar" node tools/test-explore-bar-layout.cjs
run real-map CANDIDATE_MAP_OUT="$OUT/map" node tools/test-candidate-real-map.cjs
run record RECORD_DISCOVERY_BASE=${B}index.html node tools/test-record-discovery.cjs
run record-targets MANAGE_BASE=$B MANAGE_OUT="$OUT/record-targets" node tools/test-record-targets.cjs
run record-place-name RECORD_PLACE_BASE=$B node tools/test-record-place-name.cjs
run record-alignment OPPORTUNITIES_BASE=${B}index.html OPPORTUNITIES_ALIGNMENT=1 OPPORTUNITIES_ROWS=1 OPPORTUNITIES_WIDTH=320,390 OPPORTUNITIES_THEME=dark OPPORTUNITIES_OUT="$OUT/record-alignment" node tools/test-record-opportunities.cjs
run shape-planning SHAPE_BASE=${B}index.html SHAPE_OUT="$OUT/shapes" node tools/check-trial-shape-planning.cjs
run candidate-moon MOON_BASE=${B}index.html node tools/test-record-candidate-moon.cjs
run lifecycle PREVIEW_LIFECYCLE_BASE=${B}index.html node tools/test-explore-preview-lifecycle.cjs
run auto CANDIDATE_AUTO_BASE=${B}index.html node tools/test-candidate-auto-search.cjs
run date CANDIDATE_DATE_BASE=$B node tools/test-candidate-date-navigation.cjs
run compose COMPOSE_BASE=$B node tools/test-explore-compose.cjs
run resume COMPOSE_BASE=$B node tools/test-explore-resume.cjs
run view-first VIEW_FIRST_BASE=$B node tools/test-explore-view-first.cjs
run obstruction-display OBSTRUCTION_BASE=${B}index.html OBSTRUCTION_OUT="$OUT/obstruction" node tools/test-preview-obstruction-display.cjs
run preview-calculation-cache PREVIEW_CACHE_BASE=$B PREVIEW_CACHE_OUT="$OUT/preview-calculation-cache" node tools/test-preview-calculation-cache.cjs
run preview-terrain-lifecycle PREVIEW_TERRAIN_BASE=$B PREVIEW_TERRAIN_OUT="$OUT/preview-terrain-lifecycle" node tools/test-preview-terrain-lifecycle.cjs
run candidate-decompression CANDIDATE_DECOMPRESSION_BASE=$B node tools/test-candidate-decompression.cjs
run mountain-answer MOUNTAIN_ANSWER_BASE=${B}index.html node tools/test-mountain-prepared-answer.cjs
run iss-cooperative ISS_COOPERATIVE_BASE=$B node tools/test-iss-cooperative.cjs
run tool-map-layers TOOL_MAP_BASE=$B node tools/test-tool-map-layers.cjs
run error-log ERROR_LOG_BASE=$B node tools/test-trial-error-log.cjs
exit $failed
