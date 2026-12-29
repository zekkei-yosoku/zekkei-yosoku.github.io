// 建物の高さのデータ（PLATEAU）が配られていない区画の街並み。浦安市が無く、舞浜の対象の手前に何も描かれないまま
// 何も断っていなかった（2026-12-29 ユーザー「タワテラ見ると周りの建物が表示されないんだけど」）。
// データのある区画には何も足さない。高さは同梱の一覧（OpenStreetMap、20m以上）なので、目安の影にする。
const ROUGH_LIMIT = 80;
/// 3次メッシュの番号（8桁、約1km四方）。高さのデータはこの区画ごとにある。上6桁は共通の mesh2
const heightMesh = (lat, lon) => `${AstroNotes.Geo.mesh2(lat, lon)}${Math.floor(lat * 120) % 10}${Math.floor(lon * 80) % 10}`;
const roughParts = new Map();
function readRoughPart(url) {
  if (!roughParts.has(url)) roughParts.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .catch((e) => { roughParts.delete(url); throw e; }));
  return roughParts.get(url);
}
/// その区画に高さのデータがあるか。読めなければ失敗（「無い」とは言わない）
async function heightCoverage(codes) {
  // 試用版は大きなデータを本体の data/ から読む（探すと同じ指定）
  const base = `${document.querySelector('meta[name="astronotes-data-base"]')?.content || "data/"}building-heights/`, { parts } = await readRoughPart(`${base}index.json`), have = new Set();
  for (const part of new Set(codes.map((c) => c.slice(0, 4)))) {
    if (!parts[part]) continue;
    const { meshes } = await readRoughPart(`${base}${part}/index.json?v=${parts[part][0]}`);
    for (const code of codes) if (meshes[code]) have.add(code);
  }
  return have;
}
/// 目標の手前で、図の幅に入る建物を見かけの高い順に選ぶ。目標そのものは入れない
function roughTowers(buildings, { observer, target, distanceKm, azimuth, spanDeg }) {
  const out = [];
  for (const b of buildings) {
    if (Math.abs(b.latitude - observer.latitude) * 111 > distanceKm || AstroNotes.Geo.angleDiff(b.longitude, observer.longitude) * 60 > distanceKm) continue;
    const d = AstroNotesTerrain.distanceKm(observer.latitude, observer.longitude, b.latitude, b.longitude), r = Math.max(5, b.radiusM) / 1000;
    if (d >= distanceKm || d <= r + .03) continue;
    const bearing = AstroNotesTerrain.bearing(observer.latitude, observer.longitude, b.latitude, b.longitude), half = Math.asin(r / d) * 180 / Math.PI;
    if (Math.abs(AstroNotes.Geo.angleDiff(bearing, azimuth)) > spanDeg + half) continue;
    if (AstroNotesTerrain.distanceKm(target.latitude, target.longitude, b.latitude, b.longitude) <= r + .02) continue;
    out.push({ ...b, distanceKm: d, bearing, halfDeg: half, mesh: heightMesh(b.latitude, b.longitude) });
  }
  return out.sort((a, b) => b.heightM / b.distanceKm - a.heightM / a.distanceKm);
}
/// 方位ごとの街並みの高さへ、目安の建物を重ねる（高い方を残す）
function withRoughTowers(rows, bearings, stepDeg, towers) {
  return bearings.map((bearing, i) => towers.reduce((row, t) =>
    t.angle > row.angle && Math.abs(AstroNotes.Geo.angleDiff(t.bearing, bearing)) <= Math.max(t.halfDeg, stepDeg / 2) ? { ...row, angle: t.angle } : row,
  rows?.[i] || { angle: -Infinity, complete: false }));
}
/// { towers, noData }: データの無い区画に立つ建物（見かけの角度つき）と、図の範囲にデータの無い街があるか
async function readRoughTown(view, { buildings, angleOf, halfWidthDeg }) {
  const own = heightMesh(view.target.latitude, view.target.longitude), all = roughTowers(await buildings().catch(() => []), view);
  const have = await heightCoverage([...new Set([own, ...all.map((b) => b.mesh)])]);
  const towers = all.filter((b) => !have.has(b.mesh)).slice(0, ROUGH_LIMIT);
  // 標高は読めない時も 0 で返るので、0 は目標の地面とみなす（高台の建物を海面から測らない）
  const ground = towers.length ? await AstroNotesTerrain.tileElevations(towers, 13).catch(() => []) : [];
  towers.forEach((b, i) => { b.angle = angleOf(b.distanceKm, (ground[i] || view.target.groundM || 0) + b.heightM); });
  const shown = towers.some((b) => Math.abs(AstroNotes.Geo.angleDiff(b.bearing, view.azimuth)) <= halfWidthDeg + b.halfDeg);
  // 影の説明は、図を動かすと見えてくる影にも要るので、いま図の外にある分も数える
  return { towers, shown: towers.length > 0, noData: shown || !have.has(own) };
}
const roughTownNote = ({ noData, shown }) => !noData ? "" : `この辺りは建物の高さのデータがありません${shown ? "。影は高さ20m以上の建物の目安です" : ""}`;
export {withRoughTowers,readRoughTown,roughTownNote};
