  // ---------------------------------------------------------------- 近くの建物（2026-10-06）
  //
  // 候補地の見通しに、**立つ点の近くの普通の建物**を入れる。同梱の高い建物（7階以上・20m以上）と OpenStreetMap の高さ付きの建物だけでは、
  // 新四谷見附橋から東京スカイツリー（月の高さ4.5°）の線が 90m 先から高さタグの無い建物6棟に掛かっていたのに、候補に出ていた（ユーザー報告）。
  // 国土地理院の最適化ベクトルタイルの建物（BldA 層）は全国にあり、種別がある（地図記号の定義。国土地理院「地図記号」）:
  //   3101 普通建物 … 3階未満（木造は3階以上も）  3102 堅ろう建物 … 非木造で地上3階相当以上・60m未満  3103 高層建物 … 60m以上
  //   3111・3112 無壁舎（屋根だけ。駐輪場・ホームの屋根など）は入れない
  // 高さは入っていないので、**種別の下限**を使う（低めに見積もる＝隠れると言い過ぎない）。普通建物は平屋の屋根まで（約6m）、
  // 堅ろう建物は3階（約10m）、高層建物は60m。z16 で1枚 約600m 四方・50KB 前後（水域と同じタイル）
  const GSI_BUILDING_MIN_M = { 3101: 6, 3102: 10, 3103: 60 };
  // 2026-11-12: 手元に持つのは、高さの種別がある建物の外周だけを詰めた形（升目の座標の整数と、緯度経度の外接箱）。
  // 前は200枚を入れた順に捨てていて、スカイツリーへ向かう線が皆通る升目ほど捨てては取り直していた
  // （候補探索の15分で同じ升目を最大431回、合わせて約10.6万回・3.35GB）。使うたびに後ろへ回し、最後に使った順で捨てる。
  // 1枚は都心で約114KB（前の形は約794KB。2026-11-12 Chromeで測定）。1200枚で前の200枚と同じくらいのメモリ
  const BUILDING_TILE_LIMIT = 2400;
  const buildingTiles = new Map();
  function packBuildingTile(tile, x, y) {
    const n = 2 ** WATER_Z, keep = [];
    tile.polys.forEach((rings, i) => { if (GSI_BUILDING_MIN_M[tile.codes[i]] && rings[0]?.length) keep.push(i); });
    const count = keep.length, start = new Uint32Array(count + 1);
    for (let k = 0; k < count; k++) start[k + 1] = start[k] + tile.polys[keep[k]][0].length;
    // 升目の座標は 0〜4096 と少しのはみ出しなので、ふつうは16bitに収まる
    const small = keep.every((i) => tile.polys[i][0].every(([px, py]) => px >= -32768 && px <= 32767 && py >= -32768 && py <= 32767));
    const xy = small ? new Int16Array(start[count] * 2) : new Int32Array(start[count] * 2), box = new Float64Array(count * 4), codes = new Uint16Array(count);
    for (let k = 0; k < count; k++) {
      const ring = tile.polys[keep[k]][0];
      let s = Infinity, w = Infinity, nn = -Infinity, e = -Infinity;
      ring.forEach(([px, py], j) => {
        xy[(start[k] + j) * 2] = px; xy[(start[k] + j) * 2 + 1] = py;
        const fx = (x + px / tile.extent) / n, fy = (y + py / tile.extent) / n;
        const la = Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180 / Math.PI, lo = fx * 360 - 180;
        if (la < s) s = la; if (la > nn) nn = la; if (lo < w) w = lo; if (lo > e) e = lo;
      });
      box.set([s, w, nn, e], k * 4); codes[k] = tile.codes[keep[k]];
    }
    return { x, y, extent: tile.extent, count, start, xy, box, codes };
  }
  function buildingClusters(tile) {
    const bins = new Map();
    for (let i = 0; i < tile.count; i++) {
      const [s, w, n, e] = tile.box.subarray(i * 4, i * 4 + 4);
      const x = Math.floor((tileXf((w + e) / 2, WATER_Z) - tile.x) * 8);
      const y = Math.floor((tileYf((s + n) / 2, WATER_Z) - tile.y) * 8);
      // A buffered tile can contain features with centres just beyond its edge.
      const id = Math.max(0, Math.min(7, x)) + 8 * Math.max(0, Math.min(7, y));
      const group = bins.get(id) || { s: Infinity, w: Infinity, n: -Infinity, e: -Infinity, indexes: [] };
      group.s = Math.min(group.s, s); group.w = Math.min(group.w, w);
      group.n = Math.max(group.n, n); group.e = Math.max(group.e, e);
      group.indexes.push(i);
      bins.set(id, group);
    }
    const Indices = tile.count <= 65536 ? Uint16Array : Uint32Array;
    return [...bins.values()].map(group => ({ ...group, indexes: Indices.from(group.indexes) }));
  }
  function buildingRing(t, k) {
    const n = 2 ** WATER_Z, ring = [];
    for (let j = t.start[k]; j < t.start[k + 1]; j++) {
      const fx = (t.x + t.xy[j * 2] / t.extent) / n, fy = (t.y + t.xy[j * 2 + 1] / t.extent) / n;
      ring.push([Math.atan(Math.sinh(Math.PI * (1 - 2 * fy))) * 180 / Math.PI, fx * 360 - 180]);
    }
    return ring;
  }
  function loadBuildingTile(x, y, fetchImpl) {
    const key = `${x}/${y}`;
    if (buildingTiles.has(key)) { const hit = buildingTiles.get(key); buildingTiles.delete(key); buildingTiles.set(key, hit); return hit; }
    const p = (async () => {
      try {
        const res = await fetchImpl(`${WATER_TILE}/${WATER_Z}/${x}/${y}.pbf`);
        if (res.status === 404) return packBuildingTile({ extent: 4096, polys: [], codes: [] }, x, y);   // 外洋の升目
        if (!res.ok) return null;
        return packBuildingTile(decodeWaterLayer(new Uint8Array(await res.arrayBuffer()), "BldA", "vt_code"), x, y);
      } catch { return null; }
    })();
    buildingTiles.set(key, p);
    p.then((v) => { if (v === null && buildingTiles.get(key) === p) buildingTiles.delete(key); });
    if (buildingTiles.size > BUILDING_TILE_LIMIT) buildingTiles.delete(buildingTiles.keys().next().value);
    return p;
  }

  /**
   * `from` から `to` への線分が通る建物（国土地理院の建物）。線が最初に入る距離 `entryM` と、その点 `entry`、種別の下限の高さ `minHeightM`。
   * **立つ点を含む建物は入れない**（展望台・駅の上などは、目の高さで表す。月の地平線の建物と同じ決まり）。
   * タイルが1枚でも取れなければ null（呼び手は「確かめられなかった」として、隠れると決めない）
   */
  async function gsiBuildingsAlong(from, to, { fetchImpl = (typeof fetch === "function" ? (u) => fetch(u, { mode: "cors", signal: global.AbortSignal?.timeout(8000) }) : null) } = {}) {
    if (!fetchImpl || !inJapan(from.latitude, from.longitude)) return null;
    const totalM = distanceKm(from.latitude, from.longitude, to.latitude, to.longitude) * 1000;
    const brg = bearing(from.latitude, from.longitude, to.latitude, to.longitude) * Math.PI / 180;
    const cosLat = Math.cos(from.latitude * Math.PI / 180), ux = Math.sin(brg), uy = Math.cos(brg);
    const xy = (la, lo) => [(lo - from.longitude) * 111320 * cosLat, (la - from.latitude) * 110540];
    // 線が通る升目（50m おきに拾う。升目は約600m）
    const keys = new Set();
    for (let d = 0; d <= totalM + 50; d += 50) {
      const pt = destination(from.latitude, from.longitude, brg * 180 / Math.PI, Math.min(d, totalM) / 1000);
      keys.add(`${Math.floor(tileXf(pt.longitude, WATER_Z))}/${Math.floor(tileYf(pt.latitude, WATER_Z))}`);
    }
    const tiles = await Promise.all([...keys].map((k) => { const [x, y] = k.split("/").map(Number); return loadBuildingTile(x, y, fetchImpl).then((t) => [x, y, t]); }));
    if (tiles.some(([, , t]) => t === null)) return null;
    const out = [];
    const south = Math.min(from.latitude, to.latitude), north = Math.max(from.latitude, to.latitude), west = Math.min(from.longitude, to.longitude), east = Math.max(from.longitude, to.longitude);
    const inSearchBounds = (s, w, n, e) => n >= south && s <= north && e >= west && w <= east;
    const clustersOverlap = ({s, w, n, e}) => {
      if (!inSearchBounds(s, w, n, e)) return false;
      const c = [xy(s, w), xy(s, e), xy(n, w), xy(n, e)];
      let left = false, right = false;
      for (const [x, y] of c) {
        const side = x * uy - y * ux;
        if (side >= -1e-5) left = true;
        if (side <= 1e-5) right = true;
      }
      return left && right;
    };
    for (const [, , tile] of tiles) {
      let indices;
      if (tile.count >= 96 && tile.consulted) {
        // The cluster boxes only avoid examining off-line buildings. Keep the
        // original tile/feature order for equal entry distances.
        tile.clusters ||= buildingClusters(tile);
        indices = [];
        for (const group of tile.clusters) {
          if (clustersOverlap(group)) for (const i of group.indexes) indices.push(i);
        }
        indices.sort((a, b) => a - b);
      } else tile.consulted = true;
      const count = indices?.length ?? tile.count;
      for (let j = 0; j < count; j++) {
        const i = indices ? indices[j] : j;
        const minHeightM = GSI_BUILDING_MIN_M[tile.codes[i]];
        const gs = tile.box[i * 4], gw = tile.box[i * 4 + 1], gn = tile.box[i * 4 + 2], ge = tile.box[i * 4 + 3];
        if (gn < south || gs > north || ge < west || gw > east) continue;
        // All four corners of the box on one side of the line, or all before its start or after its end: no edge can
        // cross the segment and the start point is not inside.
        // (Plain numbers: a line over a city asks this of tens of thousands of boxes.)
        const x0 = (gw - from.longitude) * 111320 * cosLat, x1 = (ge - from.longitude) * 111320 * cosLat;
        const y0 = (gs - from.latitude) * 110540, y1 = (gn - from.latitude) * 110540;
        let left = 0, right = 0, tMin = Infinity, tMax = -Infinity;
        for (let corner = 0; corner < 4; corner++) {
          const x = corner & 1 ? x1 : x0, y = corner & 2 ? y1 : y0, side = x * uy - y * ux, t = x * ux + y * uy;
          if (side > 1e-6) left++; else if (side < -1e-6) right++; else { left++; right++; }
          if (t < tMin) tMin = t; if (t > tMax) tMax = t;
        }
        if (!left || !right || tMax < -1e-6 || tMin > totalM + 1e-6) continue;
        const ring = buildingRing(tile, i);
        const pts = ring.map(([la, lo]) => xy(la, lo));
        let entry = null, inside = false;
        for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
          const [x1, y1] = pts[b], [x2, y2] = pts[a];
          if ((y1 > 0) !== (y2 > 0) && 0 < (x2 - x1) * (0 - y1) / (y2 - y1) + x1) inside = !inside;
          const ex = x2 - x1, ey = y2 - y1, den = ux * ey - uy * ex;
          if (Math.abs(den) < 1e-9) continue;
          const t = (x1 * ey - y1 * ex) / den, u = (x1 * uy - y1 * ux) / den;
          if (u < 0 || u > 1 || t < 0 || t > totalM) continue;
          if (entry === null || t < entry) entry = t;
        }
        if (inside || entry === null) continue;
        out.push({ ring, code: tile.codes[i], minHeightM, entryM: entry,
          entry: destination(from.latitude, from.longitude, brg * 180 / Math.PI, entry / 1000) });
      }
    }
    // 升目の境で1棟が2つに分かれていることがある。近い方の入口だけ使えば足りる（判定は最も高く見える1棟で決まる）
    return out.sort((a, b) => a.entryM - b.entryM);
  }

  /**
   * 点ごとに水の上か。true＝水（海・湖・池・川）、false＝陸、null＝分からない（日本の外・通信の失敗）。
   * 呼び手は null を「確かめられなかった」として扱う（陸と決めつけない）。
   */
  /// 目標の下を隠す手前の地形が何か（2026-11-12 ユーザー「何メートル先のとかいらない」「堤防なのか土手なのか建物なのかとかの方がいい」）。
  /// sky は一番高く見える地面（観測点からの距離 distanceM・標高 terrainM・その手前80m以内から上がる高さ riseM・向こう80m以内で下がる高さ dropM）、
  /// eye は目の海抜。上がった分の半分以上（1.5m以上）向こうで下がる細い高まりは、前後300m以内に国土地理院の水域があれば堤防、無ければ土手
  /// （河川敷から見る堤防は、川が見る人の後ろにある）。向こうで8m以上かつ上がった分の2倍以上下がるのは台地の崖の縁（里見公園から江戸川側）。
  /// 3km以上先で目より100m以上高ければ山、目より2m以上高ければ高台、
  /// それより低い地面に隠れるのは地球の丸み（2026-11-13 ユーザー「そもそも地平線とかって必要?」。地平線という言葉は使わない）
  async function obstacleKind(observer, azimuth, sky, eye, opts = {}) {
    if (!sky || !Number.isFinite(sky.distanceM) || !Number.isFinite(sky.terrainM)) return null;
    if (sky.dropM >= Math.max(1.5, 0.5 * (sky.riseM || 0))) {
      if (sky.dropM >= 8 && sky.dropM >= 2 * (sky.riseM || 0)) return "崖の縁";
      const pts = [];
      for (let m = -300; m <= 300; m += 25) {
        const d = sky.distanceM + m;
        if (m) pts.push(destination(observer.latitude, observer.longitude, d >= 0 ? azimuth : (azimuth + 180) % 360, Math.abs(d) / 1000));
      }
      let wet = [];
      try { wet = await (opts.waterAt || waterAt)(pts, opts); } catch { wet = []; }
      return wet.some((v) => v === true) ? "堤防" : "土手";
    }
    if (sky.distanceM >= 3000 && sky.terrainM - eye >= 100) return "山";
    return sky.terrainM >= eye + 2 ? "高台" : "地球の丸み";
  }

  async function waterAt(points, { fetchImpl = (typeof fetch === "function" ? (u) => fetch(u, { mode: "cors", signal: global.AbortSignal?.timeout(8000) }) : null),
                                   useDem = typeof document !== "undefined" } = {}) {
    if (!fetchImpl) return points.map(() => null);
    return Promise.all(points.map(async (pt) => {
      if (!inJapan(pt.latitude, pt.longitude)) return null;
      // 標高タイル（z11・約20km 四方）が丸ごと無い升目は外洋。水域タイルを取りに行かない
      // （外洋の水域タイルも 404 で、ISS の帯が太平洋を通る回に1点ずつ 404 が並んでいた。2026-10-01）
      if (useDem) {
        const dx = Math.floor(tileXf(pt.longitude, 11)), dy = Math.floor(tileYf(pt.latitude, 11));
        await loadTile(11, dx, dy);
        if (demMissing.has(`11/${dx}/${dy}`)) return true;
      }
      const fx = tileXf(pt.longitude, WATER_Z), fy = tileYf(pt.latitude, WATER_Z);
      const tile = await loadWaterTile(Math.floor(fx), Math.floor(fy), fetchImpl);
      if (tile === null) return null;
      if (tile === "sea") return true;
      return inWaterLayer(tile, (fx % 1) * tile.extent, (fy % 1) * tile.extent);
    }));
  }

