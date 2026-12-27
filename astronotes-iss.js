/*
 * AstroNotes — ISS が月（太陽）の前を横切る場所と時刻
 *
 * **考え方。** 月の中心から ISS を通る直線を地面まで伸ばすと、そこに立つ人には
 * ISS がちょうど月の中心を横切って見える。時刻を進めるとその点が地面を走り、
 * **中心線**ができる。中心線から左右に少しずれても、月の円盤の中は通る。その幅が**見える帯**。
 *
 * ISS の位置は CelesTrak の軌道要素（TLE）を SGP4 で進めて出す（`satellite.js`、MIT。vendor に同梱）。
 * 月と太陽は `astronotes-astro.js`（JPL Horizons と照合済み、ずれ 0.001° 程度）。
 *
 * **当たるのは1〜3日先まで。** ISS はときどき高度を上げる（リブースト）し、
 * 軌道要素は日に何度も更新される。当日にもう一度開き直すこと。
 *
 * `sat` は satellite.js の関数（twoline2satrec / propagate / gstime / eciToEcf / ecfToLookAngles）を
 * 入れた入れ物。画面は動的 import で、検査は Node の import で渡す。
 */
(function (global) {
  "use strict";
  const Core = (global.AstroNotes || (typeof require !== "undefined" ? require("./astronotes-core.js") : null));

  const A = global.AstroNotesAstro || (typeof require !== "undefined" ? require("./astronotes-astro.js") : null);
  if (!A) throw new Error("astro が先に要ります");

  const DEG = Math.PI / 180;
  // WGS84
  const WGS_A = 6378.137, WGS_F = 1 / 298.257223563, WGS_E2 = WGS_F * (2 - WGS_F);
  const WGS_B = WGS_A * (1 - WGS_F);

  // Synchronous callers and the UI consume the same sequence of numerical steps.
  // Yielding keeps one scan's boundary/refinement state; splitting into days would not.
  function finishSteps(steps) {
    let next; do { next = steps.next(); } while (!next.done);
    return next.value;
  }
  async function finishStepsAsync(steps, { isCurrent = () => true,
    yieldTask = () => new Promise(resolve => setTimeout(resolve, 0)), clock = () => performance.now(), onProgress } = {}) {
    const check = () => { if (!isCurrent()) { const error = Error('calculation-cancelled'); error.name = 'AbortError'; throw error; } };
    let deadline = clock() + 8;
    try {
      while (true) {
        check();
        const next = steps.next();
        check();
        if (next.done) return next.value;
        if (next.value !== undefined) onProgress?.(next.value);
        if (clock() >= deadline) { await yieldTask(); check(); deadline = clock() + 8; }
      }
    } finally { steps.return(); }
  }

  /// CelesTrak の3行（名前・1行目・2行目）を読む
  function parseTle(text) {
    const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const i = lines.findIndex((l) => l.startsWith("1 "));
    if (i < 0 || !lines[i + 1] || !lines[i + 1].startsWith("2 ")) return null;
    const l1 = lines[i], l2 = lines[i + 1];
    // 元期: 年の下2桁＋年内の日（小数）
    const yy = Number(l1.slice(18, 20)), doy = Number(l1.slice(20, 32));
    const year = yy < 57 ? 2000 + yy : 1900 + yy;
    const epochMs = Date.UTC(year, 0, 1) + (doy - 1) * 86400000;
    return { name: i > 0 ? lines[i - 1] : "ISS", catnr: Number(l1.slice(2, 7)), line1: l1, line2: l2, epochMs };
  }

  /// CelesTrak の GROUP の応答（名前・1行目・2行目の繰り返し）を全部読む
  function parseTleList(text) {
    const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const out = [];
    for (let i = 0; i + 1 < lines.length; i++) {
      if (!lines[i].startsWith("1 ") || !lines[i + 1].startsWith("2 ")) continue;
      const name = i > 0 && !/^[12] /.test(lines[i - 1]) ? lines[i - 1] : "";
      const t = parseTle(`${name}\n${lines[i]}\n${lines[i + 1]}`);
      if (t) out.push({ ...t, name: name || String(t.catnr) });
      i++;
    }
    return out;
  }

  /// 緯度・経度・高さ[km] → 地球固定座標[km]
  function geodeticToEcef(latDeg, lonDeg, hKm = 0) {
    const la = latDeg * DEG, lo = lonDeg * DEG;
    const N = WGS_A / Math.sqrt(1 - WGS_E2 * Math.sin(la) ** 2);
    return { x: (N + hKm) * Math.cos(la) * Math.cos(lo), y: (N + hKm) * Math.cos(la) * Math.sin(lo),
             z: (N * (1 - WGS_E2) + hKm) * Math.sin(la) };
  }

  /// 地球固定座標 → 緯度・経度（Bowring。地表の点なので1回で十分）
  function ecefToGeodetic({ x, y, z }) {
    const p = Math.hypot(x, y);
    const th = Math.atan2(z * WGS_A, p * WGS_B);
    const ep2 = (WGS_A * WGS_A - WGS_B * WGS_B) / (WGS_B * WGS_B);
    const lat = Math.atan2(z + ep2 * WGS_B * Math.sin(th) ** 3, p - WGS_E2 * WGS_A * Math.cos(th) ** 3);
    return { latitude: lat / DEG, longitude: Math.atan2(y, x) / DEG };
  }

  /**
   * 天体の中心 B から衛星 S を通る直線が、地面（楕円体）に当たる点。
   * S の先（B から見て S より遠い側）で、いちばん手前の交点。無ければ null。
   */
  function groundPoint(B, S) {
    const d = { x: S.x - B.x, y: S.y - B.y, z: S.z - B.z };
    const a2 = WGS_A * WGS_A, b2 = WGS_B * WGS_B;
    const qa = (d.x * d.x + d.y * d.y) / a2 + d.z * d.z / b2;
    const qb = 2 * ((B.x * d.x + B.y * d.y) / a2 + B.z * d.z / b2);
    const qc = (B.x * B.x + B.y * B.y) / a2 + B.z * B.z / b2 - 1;
    const disc = qb * qb - 4 * qa * qc;
    if (disc < 0) return null;
    const u = (-qb - Math.sqrt(disc)) / (2 * qa);   // 天体の側から見て最初に当たる点
    if (!(u > 1)) return null;                       // 衛星より手前では意味がない
    return { x: B.x + u * d.x, y: B.y + u * d.y, z: B.z + u * d.z };
  }

  /// 地表の2点の距離[km]（球で十分）
  function distanceKm(aLat, aLon, bLat, bLon) {
    const dLat = (bLat - aLat) * DEG, dLon = (bLon - aLon) * DEG;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * DEG) * Math.cos(bLat * DEG) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /// 衛星の地球固定座標[km]
  function satEcef(sat, rec, ms) {
    const date = new Date(ms);
    const pv = sat.propagate(rec, date);
    if (!pv || !pv.position) return null;
    const e = sat.eciToEcf(pv.position, sat.gstime(date));
    return { x: e.x, y: e.y, z: e.z };
  }

  /// 観測点から見た2つの方向（地球固定座標）の角度[度]
  function separationDeg(O, P, Q) {
    const a = { x: P.x - O.x, y: P.y - O.y, z: P.z - O.z }, b = { x: Q.x - O.x, y: Q.y - O.y, z: Q.z - O.z };
    const c = (a.x * b.x + a.y * b.y + a.z * b.z) / (Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z));
    return Math.acos(Math.max(-1, Math.min(1, c))) / DEG;
  }

  /// 観測点から見た方向の高度[度]（大気差なし）
  function altitudeDeg(O, P, latDeg, lonDeg) {
    const la = latDeg * DEG, lo = lonDeg * DEG;
    const d = { x: P.x - O.x, y: P.y - O.y, z: P.z - O.z };
    const up = Math.cos(la) * Math.cos(lo) * d.x + Math.cos(la) * Math.sin(lo) * d.y + Math.sin(la) * d.z;
    return Math.asin(up / Math.hypot(d.x, d.y, d.z)) / DEG;
  }

  /**
   * その観測点で、ISS が天体の円盤の中を通る時間[秒]と、いちばん近づく角度[度]。
   * 中心線の点で呼ぶと通過の長さ、ずらした点で呼ぶと帯の縁を探せる。
   */
  function passAt(...args) { return finishSteps(passAtSteps(...args)); }
  function* passAtSteps(sat, rec, body, obsLat, obsLon, tCenter, { spanS = 6, stepS = 0.02 } = {}) {
    const O = geodeticToEcef(obsLat, obsLon, 0);
    let best = { sep: 99, t: tCenter }, inside = 0;
    const radius = body === "moon" ? A.moonAngularRadius(A.bodyEcef("moon", tCenter).distanceKm)
      : A.sunAngularRadius(A.bodyEcef("sun", tCenter).distanceKm);
    let step = 0;
    for (let t = tCenter - spanS * 1000; t <= tCenter + spanS * 1000; t += stepS * 1000) {
      if (++step % 32 === 0) yield;
      const S = satEcef(sat, rec, t); if (!S) continue;
      const sep = separationDeg(O, S, A.bodyEcef(body, t));
      if (sep < best.sep) best = { sep, t };
      if (sep < radius) inside += stepS;
    }
    return { minSep: best.sep, at: best.t, durationS: inside, radius };
  }

  /**
   * これからの通過を探す。
   * @param {object} sat     satellite.js の関数
   * @param {object} tle     parseTle の結果
   * @param {object} opts    { center:{latitude,longitude}, radiusKm, fromMs, hours, body, minAltDeg }
   * @returns {Array} 近い順ではなく時刻順。各回に中心線・帯の幅・通過の長さ・天体の高さ
   */
  function transits(sat, tle, options) { return finishSteps(transitSteps(sat, tle, options)); }
  function transitsAsync(sat, tle, options, control) { return finishStepsAsync(transitSteps(sat, tle, options), control); }
  function* transitSteps(sat, tle, {
    center, radiusKm = 150, fromMs = Date.now(), hours = 72, body = "moon", minAltDeg = 5, coarseS = 5,
  } = {}) {
    const rec = sat.twoline2satrec(tle.line1, tle.line2);
    const out = [];
    let run = null;
    const flush = function* () { if (run) { const t = yield* refine(sat, rec, body, run, center, radiusKm, minAltDeg); if (t) out.push(t); run = null; } };
    let step = 0;
    for (let t = fromMs; t <= fromMs + hours * 3600000; t += coarseS * 1000) {
      if (++step % 32 === 0) yield (t - fromMs) / (hours * 3600000);   // 走査の進み具合（0〜1）
      const S = satEcef(sat, rec, t);
      const g = S && groundPoint(A.bodyEcef(body, t), S);
      const p = g && ecefToGeodetic(g);
      // 粗い刻みでは点が数百kmずつ跳ぶので、広めの円で拾ってから細かく解く
      const near = p && distanceKm(center.latitude, center.longitude, p.latitude, p.longitude) < radiusKm + 400;
      if (near) { if (!run) run = { from: t, to: t }; else run.to = t; }
      else if (run) yield* flush();
    }
    yield* flush();
    return out;
  }

  /// 粗く拾った区間を 0.2秒刻みで解き直し、中心線と、観測点にいちばん近い点を出す
  function* refine(sat, rec, body, run, center, radiusKm, minAltDeg) {
    const track = [];
    let step = 0;
    for (let t = run.from - 10000; t <= run.to + 10000; t += 200) {
      if (++step % 32 === 0) yield;
      const S = satEcef(sat, rec, t);
      const B = A.bodyEcef(body, t);
      const g = S && groundPoint(B, S);
      if (!g) continue;
      const p = ecefToGeodetic(g);
      const alt = altitudeDeg(g, B, p.latitude, p.longitude);
      if (alt < minAltDeg) continue;
      track.push({ ...p, at: t, altitude: alt, rangeKm: Math.hypot(S.x - g.x, S.y - g.y, S.z - g.z) });
    }
    if (track.length < 2) return null;
    let bi = 0, bd = Infinity;
    track.forEach((q, i) => { const d = distanceKm(center.latitude, center.longitude, q.latitude, q.longitude); if (d < bd) { bd = d; bi = i; } });
    if (bd > radiusKm) return null;
    const c = track[bi];
    const pass = yield* passAtSteps(sat, rec, body, c.latitude, c.longitude, c.at);
    // 帯の半幅: 中心線に直角な向きへずらし、ISS がちょうど円盤の縁をかすめる距離
    const a = track[Math.max(0, bi - 1)], b = track[Math.min(track.length - 1, bi + 1)];
    const dirN = (b.latitude - a.latitude), dirE = (b.longitude - a.longitude) * Math.cos(c.latitude * DEG);
    const n = Math.hypot(dirN, dirE) || 1;
    const perpN = -dirE / n, perpE = dirN / n;     // 中心線に直角（北・東の成分）
    const off = (km) => ({ latitude: c.latitude + perpN * km / 111.2,
                           longitude: c.longitude + perpE * km / (111.2 * Math.cos(c.latitude * DEG)) });
    let lo = 0, hi = 30;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2, q = off(mid);
      const pa = yield* passAtSteps(sat, rec, body, q.latitude, q.longitude, c.at, { spanS: 4, stepS: 0.05 });
      if (pa.minSep < pa.radius) lo = mid; else hi = mid;
    }
    const B = A.bodyEcef(body, c.at);
    const obs = { latitude: c.latitude, longitude: c.longitude, elevation: 0 };
    const st = body === "moon" ? A.moon(c.at, obs) : A.sun(c.at, obs);
    return {
      body, at: pass.at, durationS: Math.round(pass.durationS * 100) / 100,
      center: { latitude: c.latitude, longitude: c.longitude },
      distanceKm: Math.round(bd * 10) / 10,
      halfWidthKm: Math.round(lo * 100) / 100,
      rangeKm: Math.round(c.rangeKm),
      altitude: st.apparentAltitude, azimuth: st.azimuth,
      illuminated: body === "moon" ? st.illuminatedFraction : null,
      sunAltitude: A.sun(c.at, obs).apparentAltitude,
      bodyDistanceKm: B.distanceKm,
      track: track.map((q) => ({ latitude: q.latitude, longitude: q.longitude, at: q.at })),
    };
  }

  // The forecast search stays local. Trace the selected crossing to its geometric
  // limits separately so the search radius never sets an endpoint on the map.
  function transitMapTrack(sat, tle, crossing, control) {
    return finishStepsAsync(transitMapSteps(sat, tle, crossing), control);
  }

  function* transitMapSteps(sat, tle, { body, at, halfWidthKm }) {
    const rec = sat.twoline2satrec(tle.line1, tle.line2);
    const turnsPerDay = Number(tle.line2.slice(52, 63));
    if (!Number.isFinite(turnsPerDay) || turnsPerDay <= 0) return [];
    const halfOrbit = 43200000 / turnsPerDay;
    const stepMs = Math.max(1000, Math.ceil(halfOrbit / 900));
    const sample = (time) => {
      const S = satEcef(sat, rec, time), B = A.bodyEcef(body, time);
      const O = S && groundPoint(B, S);
      if (!O) return null;
      const p = ecefToGeodetic(O);
      if (altitudeDeg(O, B, p.latitude, p.longitude) < 5) return null;
      return { ...p, at: time, S, B };
    };
    const seed = sample(at);
    if (!seed) return [];
    const sides = [];
    for (const direction of [-1, 1]) {
      const side = [];
      for (let step = 1; step * stepMs <= halfOrbit; step++) {
        if (step % 24 === 0) yield;
        const q = sample(at + direction * step * stepMs);
        if (!q) break;
        side.push(q);
      }
      sides.push(side);
    }
    const line = [...sides[0].reverse(), seed, ...sides[1]];
    const radiusFor = body === "moon" ? A.moonAngularRadius : A.sunAngularRadius;
    const result = [];
    for (const [i, q] of line.entries()) {
      if (i % 24 === 0) yield;
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
      const north = b.latitude - a.latitude;
      const cosLat = Math.max(0.001, Math.cos(q.latitude * DEG));
      const east = Core.Geo.angleDiff(b.longitude, a.longitude) * cosLat;
      const norm = Math.hypot(north, east);
      let half = halfWidthKm;
      if (norm > 0) {
        // Local angular scale across the ground track, measured one km off it.
        const side = geodeticToEcef(q.latitude - east / norm / 110.54, q.longitude + north / norm / (111.32 * cosLat));
        const degreesPerKm = separationDeg(side, q.S, q.B);
        if (degreesPerKm > 0) half = radiusFor(q.B.distanceKm) / degreesPerKm;
      }
      result.push({ latitude: q.latitude, longitude: q.longitude, at: q.at, halfWidthKm: half });
    }
    return result;
  }

  // The closest approach at the chosen location can differ from the search anchor.
  function transitTimeAt(sat, tle, body, point, around, control) {
    const rec = sat.twoline2satrec(tle.line1, tle.line2);
    return finishStepsAsync(passAtSteps(sat, rec, body, point.latitude, point.longitude, around), control);
  }

  // ---------------------------------------------------------------- 通過（2026-10-21）
  //
  // 空を横切る衛星が見えるのは、**衛星に日が当たっていて、地上が暗い**とき。
  // 日が当たっているかは、衛星から太陽へ引いた線が地球（半径6371kmの球。半影は見ない）に遮られるかで決める。
  // 地上の暗さは太陽の高さ −6°（市民薄明の終わり）以下。仰角10°未満は建物や山に隠れやすいので見える回に数えない。
  const EARTH_SHADOW_R = 6371;
  const VISIBLE_MIN_EL = 10, DARK_SUN_ALT = -6;

  /// 衛星（地球固定座標）に日が当たっているか
  function sunlit(S, sun) {
    const ux = sun.x - S.x, uy = sun.y - S.y, uz = sun.z - S.z, n = Math.hypot(ux, uy, uz);
    // 太陽へ向かう線の上で地心にいちばん近い点。衛星より後ろ（太陽と反対側）なら遮られない
    const t = -(S.x * ux + S.y * uy + S.z * uz) / n;
    if (t <= 0) return true;
    return Math.hypot(S.x + ux / n * t, S.y + uy / n * t, S.z + uz / n * t) > EARTH_SHADOW_R;
  }

  /// 観測点から見た衛星の方位・仰角[度]と距離[km]
  function lookAt(sat, rec, gd, ms) {
    const S = satEcef(sat, rec, ms);
    if (!S) return null;
    const la = sat.ecfToLookAngles(gd, S);
    return { at: ms, S, azimuth: ((la.azimuth / DEG) % 360 + 360) % 360, elevation: la.elevation / DEG, rangeKm: la.rangeSat };
  }

  /**
   * 地平線より上を通る回を探す。
   * @param {object} opts { observer:{latitude,longitude,elevation[m]}, fromMs, hours, minEl（最大仰角がこれ未満の回は捨てる）, stepS, pathStepS }
   * @returns {Array} 時刻順。各回に出・最大・消、空の通り道（日が当たっているか付き）、見える区間（無ければ null）
   */
  function passes(sat, tle, options) { return finishSteps(passSteps(sat, tle, options)); }
  function passesAsync(sat, tle, options, control) { return finishStepsAsync(passSteps(sat, tle, options), control); }
  function* passSteps(sat, tle, { observer, fromMs = Date.now(), hours = 168, minEl = VISIBLE_MIN_EL, stepS = 20, pathStepS = 5 } = {}) {
    const rec = sat.twoline2satrec(tle.line1, tle.line2);
    const gd = { latitude: observer.latitude * DEG, longitude: observer.longitude * DEG, height: (observer.elevation || 0) / 1000 };
    const obs = { latitude: observer.latitude, longitude: observer.longitude, elevation: observer.elevation || 0 };
    const at = (t) => lookAt(sat, rec, gd, t);
    // 0° を横切る時刻を 0.5秒まで詰める
    const edge = (a, b) => {
      const up = b.elevation > a.elevation;
      let lo = a.at, hi = b.at;
      while (hi - lo > 500) {
        const m = (lo + hi) / 2, p = at(m);
        if (!p) break;
        if ((p.elevation > 0) === up) hi = m; else lo = m;
      }
      return at(up ? hi : lo);
    };
    const out = [];
    // いま通過中の回も拾えるよう、20分前から見る
    const end = fromMs + hours * 3600000;
    let prev = at(fromMs - 20 * 60000), run = null;
    let step = 0;
    for (let t = fromMs - 20 * 60000 + stepS * 1000; t <= end + 20 * 60000; t += stepS * 1000) {
      if (++step % 32 === 0) yield;
      const p = at(t);
      if (!p || !prev) { prev = p; run = null; continue; }
      if (prev.elevation <= 0 && p.elevation > 0) run = { rise: edge(prev, p), best: p };
      else if (run && p.elevation > run.best.elevation) run.best = p;
      if (run && prev.elevation > 0 && p.elevation <= 0) {
        const set = edge(prev, p);
        if (set.at >= fromMs && run.rise.at <= end) {
          const r = yield* finish(run.rise, run.best, set);
          if (r && r.max.elevation >= minEl) out.push(r);
        }
        run = null;
      }
      prev = p;
    }
    return out;

    function* finish(rise, best, set) {
      // 最大仰角: 粗い刻みのいちばん高い点の前後を黄金分割で詰める
      let lo = Math.max(rise.at, best.at - stepS * 1000), hi = Math.min(set.at, best.at + stepS * 1000);
      for (let i = 0; i < 30 && hi - lo > 200; i++) {
        const m1 = hi - (hi - lo) * 0.618, m2 = lo + (hi - lo) * 0.618;
        if (at(m1).elevation < at(m2).elevation) lo = m1; else hi = m2;
      }
      const max = at((lo + hi) / 2);
      const path = [];
      for (let t = rise.at; t < set.at; t += pathStepS * 1000) { if (++step % 32 === 0) yield; path.push(at(t)); }
      path.push(set);
      for (const q of path) { if (++step % 32 === 0) yield; q.lit = sunlit(q.S, A.bodyEcef("sun", q.at)); }
      const sunAlt = (t) => A.sun(t, obs).apparentAltitude;
      const dark = sunAlt(max.at) <= DARK_SUN_ALT;
      const seen = path.filter((q) => q.lit && q.elevation >= VISIBLE_MIN_EL && (dark || sunAlt(q.at) <= DARK_SUN_ALT));
      const trim = ({ at, azimuth, elevation, rangeKm, lit }) => ({ at, azimuth, elevation, rangeKm, lit });
      let visible = null;
      if (seen.length) {
        const last = seen[seen.length - 1];
        const top = seen.reduce((a, b) => (b.elevation > a.elevation ? b : a));
        // 見えている途中で消える（影に入る）のか、仰角10°まで下りて見えなくなるのか
        const next = path[path.indexOf(last) + 1];
        visible = { start: trim(seen[0]), end: trim(last), max: trim(top), entersShadow: !!next && !next.lit };
      }
      return { rise: trim(rise), max: trim(max), set: trim(set), path: path.map(trim),
        litAtMax: sunlit(max.S, A.bodyEcef("sun", max.at)), sunAltitude: sunAlt(max.at), visible };
    }
  }

  /// 衛星の真下の点（地上軌跡）。地図に線を引く用なので、高さ400km程度の点を地表の式で解く近似で足りる
  function groundTrack(sat, tle, fromMs, toMs, stepS = 15) {
    const rec = sat.twoline2satrec(tle.line1, tle.line2);
    const out = [];
    for (let t = fromMs; t <= toMs; t += stepS * 1000) {
      const S = satEcef(sat, rec, t);
      if (S) out.push({ at: t, ...ecefToGeodetic(S) });
    }
    return out;
  }

  const AstroNotesISS = { parseTle, parseTleList, transits, transitsAsync, transitMapTrack, transitTimeAt, passes, passesAsync, groundTrack, sunlit, passAt, groundPoint, geodeticToEcef, ecefToGeodetic,
                      distanceKm, separationDeg, VISIBLE_MIN_EL, DARK_SUN_ALT };
  global.AstroNotesISS = AstroNotesISS;
  if (typeof module !== "undefined" && module.exports) module.exports = AstroNotesISS;
})(typeof globalThis !== "undefined" ? globalThis : this);

/* Legacy global names remain aliases for cached integrations. */
if(typeof AstroNotes!=='undefined')globalThis.Sorami=AstroNotes;if(typeof AstroNotesAstro!=='undefined')globalThis.SoramiAstro=AstroNotesAstro;if(typeof AstroNotesISS!=='undefined')globalThis.SoramiISS=AstroNotesISS;
