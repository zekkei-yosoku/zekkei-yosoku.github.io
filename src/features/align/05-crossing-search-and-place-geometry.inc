  /// 天体の中心と、合わせたい高さ（先端＋半径×合わせ方）との差を段に分ける。`upcoming` と同じ区切り
  const rankOf = (gap, r) => (Math.abs(gap) <= (r === 0 ? 1e-5 : 0.5 * r) ? "center"
    : Math.abs(gap) <= r ? "overlap" : Math.abs(gap) <= 2 * r ? "graze" : null);
  /**
   * **選んだ合わせ方どおり**とみなすずれ（天体の半径に対する割合）。候補地はこれ以内のものだけを出す（2026-10-02）。
   * ユーザー「上の縁を選んでるのに上の縁が先端に重ならなかったりする」: それまで半径の2倍ずれた所（縁がかすめる）まで
   * 「重なる」として出していて、図では選んだ縁が先端から 0.5° 離れていた。半径の2割なら、図でも縁が先端に触れて見える
   */
  const LIMB_FIT = 0.2;
  /// 動ける場所（橋・川岸・公園）は、ずれがここまで小さくなるまで立つ点を詰める
  const LIMB_EXACT = 0.02;

  /**
   * その地点で、`approxAt` の前後に天体が目標の方位を横切る瞬間を解く。
   * 一覧（`upcoming`）の1日ぶんと同じ判定を、時刻の見当を付けて速く回す。
   * @returns {{at, gap, rank, slope, altitude, azimuth, radius, distanceKm, targetAngle, ...}|null}
   *   slope は天体の通り道の傾き（方位1°あたりの高度の変化）。立つ位置を横へ直すのに使う
   */
  function crossingNear(observer, target, body, approxAt, opts = {}) {
    const g = geometryFrom(observer, target, opts);
    if (!g) return null;
    const sign = limbById(opts.limb).sign;
    const obs = { latitude: observer.latitude, longitude: observer.longitude,
                  elevation: (observer.elevation ?? 0) + (opts.eyeM ?? 1.5) };
    const span = opts.spanMs ?? 3 * 3600000, step = opts.stepMs ?? 300000;
    const outline = rimOutline(obs, target);
    const azT = outline ? outline.azimuth : g.azimuth;
    let prev = null, best = null;
    for (let t = approxAt - span; t <= approxAt + span; t += step) {
      const diff = azDiff(bodyAt(body, t, obs).azimuth, azT);
      if (prev && Math.sign(prev.diff) !== Math.sign(diff) && Math.abs(diff - prev.diff) < 90) {
        let lo = prev.t, hi = t, loDiff = prev.diff;
        for (let k = 0; k < 30; k++) {
          const mid = (lo + hi) / 2;
          const md = azDiff(bodyAt(body, mid, obs).azimuth, azT);
          if (Math.sign(md) === Math.sign(loDiff)) { lo = mid; loDiff = md; } else hi = mid;
        }
        const at = (lo + hi) / 2;
        if (!best || Math.abs(at - approxAt) < Math.abs(best.at - approxAt)) best = { at };
      }
      prev = { t, diff };
    }
    if (!best) return null;
    const j = judge(body, best.at, obs, g.angle, sign, outline);
    best.at = j.at;
    const st = j.st, gap = j.gap;
    const rank = j.rank || rankOf(gap, st.angularRadius);
    const a = bodyAt(body, best.at - 60000, obs), b = bodyAt(body, best.at + 60000, obs);
    const dAz = azDiff(b.azimuth, a.azimuth);
    const later = b.apparentAltitude;
    return {
      at: best.at, gap, rank,
      slope: dAz !== 0 ? (b.apparentAltitude - a.apparentAltitude) / dAz : 0,
      side: later < st.apparentAltitude ? "set" : "rise",
      altitude: st.apparentAltitude, azimuth: st.azimuth, radius: st.angularRadius,
      distanceKm: g.distanceKm, targetAngle: g.angle, targetTopM: g.topM,
      illuminated: body === "moon" ? st.illuminatedFraction : null,
      sunAltitude: body === "sun" ? null : body === "moon" ? bodyAt("sun",best.at,obs).apparentAltitude : A.sun(best.at, obs).geometricAltitude,
    };
  }

  // 平面の近似（候補1つのまわり数km）。緯度1°=110.574km、経度1°=111.320km×cos(緯度)
  function localFrame(lat0, lon0) {
    const kx = Math.cos(lat0 * DEG) * 111320, ky = 110574;
    return {
      xy: (lat, lon) => [(lon - lon0) * kx, (lat - lat0) * ky],
      ll: (x, y) => ({ latitude: lat0 + y / ky, longitude: lon0 + x / kx }),
    };
  }

  /// 線分 ab と cd の交点（あれば a→b の割合 t と c→d の割合 u）
  function segmentCross(a, b, c, d) {
    const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) return null;
    const qx = c[0] - a[0], qy = c[1] - a[1];
    const t = (qx * sy - qy * sx) / den, u = (qx * ry - qy * rx) / den;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
  }
  /// 点 p から線分 ab への最短（距離と、線分上の割合）
  function nearestOnSegment(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
    const x = a[0] + t * dx, y = a[1] + t * dy;
    return { d: Math.hypot(p[0] - x, p[1] - y), t, x, y };
  }
  function insidePolygon(p, ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /// 目標のまわりに観測点を回す（距離は保ったまま方位だけ変える）。重なる位置へ横に直すのに使う
  function rotateAround(target, point, dBearing) {
    const d = TR.distanceKm(target.latitude, target.longitude, point.latitude, point.longitude);
    const b = TR.bearing(target.latitude, target.longitude, point.latitude, point.longitude);
    return TR.destination(target.latitude, target.longitude, b + dBearing, d);
  }

  /**
   * 場所の形の読み方。`g` は緯度経度を交互に並べた配列（×1e5 の整数）。
   *   shape "point" … 点。`g` は無い
   *   shape "line"  … 橋・桟橋。`g` は折れ線
   *   shape "area"  … 公園・海岸。`g` は外周（閉じていなくてよい）
   */
  function placeGeometry(p) {
    if (!p.g || p.g.length < 4) return [];
    const out = [];
    for (let i = 0; i + 1 < p.g.length; i += 2) out.push([p.g[i] / 1e5, p.g[i + 1] / 1e5]);
    return out;
  }

  /**
   * その日の線に掛かる場所を拾い、立つ位置と重なり方を決める。
   * @param {Array} lines  `line()` の結果（標高をならした線）
   * @param {Array} places 立てる場所 {id, name, kind, shape, latitude, longitude, elevationM, deckM, g, reachM}
   * @param {object} opts  partId, limb, eyeM, elevationAt(lat,lon)→標高（面・線で立つ位置の標高）
   * @returns {Promise<Array>} 重なる（かすめる）場所。立つ位置 `stand` と、そこでの `crossingNear` の結果
   */
  async function candidates(lines, places, target, body, opts = {}) {
    target=partTarget(target,opts.partId);
    const { elevationAt = null } = opts;
    const jobs = [];
    for (const l of lines) {
      const pts = l.points;
      if (!pts || pts.length < 2) continue;
      const lineBearings = pts.map((p) => TR.bearing(target.latitude, target.longitude, p.latitude, p.longitude));
      const minKm = pts[0].distanceKm, maxKm = pts[pts.length - 1].distanceKm;
      // 天体の通り道の傾き（方位1°あたりの高度）。立つ高さが違うと、重なる方位がこれで決まるぶんずれる
      const eye = opts.eyeM ?? 1.5;
      const topM = (partOf(target, opts.partId) || {}).m;
      const mid = pts[Math.floor(pts.length / 2)];
      const mo = { latitude: mid.latitude, longitude: mid.longitude, elevation: (mid.elevationM ?? 0) + eye };
      const b0 = bodyAt(body, mid.at - 60000, mo), b1 = bodyAt(body, mid.at + 60000, mo);
      const dAz = azDiff(b1.azimuth, b0.azimuth);
      const pathSlope = dAz ? (b1.apparentAltitude - b0.apparentAltitude) / dAz : 0;
      const radius = b0.angularRadius;
      for (const place of places) {
        const D = TR.distanceKm(target.latitude, target.longitude, place.latitude, place.longitude);
        const reachKm = (place.reachM || 0) / 1000;
        if (D + reachKm < minKm * 0.9 || D - reachKm > maxKm * 1.05) continue;
        // 線の方位をこの距離で読む
        let i = pts.findIndex((p) => p.distanceKm >= D);
        if (i < 0) i = pts.length - 1;
        if (i === 0) i = 1;
        const p0 = pts[i - 1], p1 = pts[i];
        const f = Math.max(0, Math.min(1, (D - p0.distanceKm) / ((p1.distanceKm - p0.distanceKm) || 1)));
        const lb = lineBearings[i - 1] + azDiff(lineBearings[i], lineBearings[i - 1]) * f;
        const pb = TR.bearing(target.latitude, target.longitude, place.latitude, place.longitude);
        if (Math.abs(azDiff(pb, lb)) > 90) continue;
        // **立つ高さで、本当の線は横にずれる。** 線は標高をならして引いてあるので、
        // その場所の高さ（点は持っている標高、面と線はその距離の生の地面）で見上げ角を出し直し、
        // 天体の通り道の傾きから、重なる方位がどれだけ動くかを見積もる
        const eLine = p0.elevationM + ((p1.elevationM ?? p0.elevationM) - p0.elevationM) * f;
        const g0 = p0.groundM ?? p0.elevationM, g1 = p1.groundM ?? p1.elevationM;
        const eRaw = g0 + (g1 - g0) * f;
        const eP = (place.shape === "point" && Number.isFinite(place.elevationM) ? place.elevationM : eRaw)
          + placeEyeM(place, eye) - eye;
        let shift = 0;
        if (Number.isFinite(topM) && pathSlope) {
          const dAlpha = targetAngle(D, eP + eye, topM) - targetAngle(D, eLine + eye, topM);
          shift = dAlpha / pathSlope;
        }
        const lateralM = Math.abs(Math.sin(azDiff(pb, lb + shift) * DEG)) * D * 1000;
        // 重なって見える幅（天体の直径ぶんの高度差を、通り道の傾きで方位に直す）＋見積もりの余裕
        const bandM = D * 1000 * ((extended(body) ? 0.5 + 2 * radius : 2 * radius) / Math.max(0.2, Math.abs(pathSlope))) * DEG;
        // 頂が輪なら、その幅（中心から縁まで 450m）と剣ヶ峰からのずれ（360m）ぶん広く拾う
        const plateauM = target.rim ? 850 : 0;
        if (lateralM > (place.reachM || 0) + bandM + plateauM + 150 + 0.004 * D * 1000) continue;
        const approxAt = p0.at + (p1.at - p0.at) * f;
        jobs.push(async () => {
          if (opts.isCurrent && !opts.isCurrent()) return null;
          const hit = await standOn(place, l, target, body, approxAt, opts, elevationAt);
          // 線の届く範囲に立ち、選んだ合わせ方どおりに重なる地点だけ。
          return hit && hit.rank && Math.abs(hit.gap) <= (hit.radius === 0 ? 1e-5 : LIMB_FIT * hit.radius)
            && hit.distanceKm >= minKm * 0.98 && hit.distanceKm <= maxKm * 1.02 ? { place, side: l.side, ...hit } : null;
        });
      }
    }
    // 標高APIの上限と同じ6地点まで。1地点ずつ待つと数百の地点で数分掛かる。
    // 応答順に依存せず、入力順で返す。
    const out = new Array(jobs.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(6, jobs.length) }, async () => {
      while (next < jobs.length && (!opts.isCurrent || opts.isCurrent())) { const i = next++; out[i] = await jobs[i](); }
    }));
    return opts.isCurrent && !opts.isCurrent() ? [] : out.filter(Boolean);
  }

  // 床高には目の高さを足す。公称の眺望高さはそのまま視点高として使う。
  const placeEyeM = (place, eyeM = 1.5) => (place.deckM || 0) + (place.heightBasis === "published-viewpoint" ? 0 : eyeM);

  /// 場所の中で立つ位置を決め、そこでの重なり方を返す
  async function standOn(place, l, target, body, approxAt, opts, elevationAt) {
    const eyeM = placeEyeM(place, opts.eyeM ?? 1.5);
    const at = async (pt, fixedElev = null) => {
      if (opts.isCurrent && !opts.isCurrent()) return null;
      const e = fixedElev !== null ? fixedElev
        : (elevationAt ? await elevationAt(pt.latitude, pt.longitude) : 0);
      if (opts.isCurrent && !opts.isCurrent() || !Number.isFinite(e)) return null;
      const obs = { latitude: pt.latitude, longitude: pt.longitude, elevation: Number.isFinite(e) ? e : 0 };
      const c = crossingNear(obs, target, body, approxAt, { ...opts, eyeM });
      return c ? { ...c, stand: { latitude: pt.latitude, longitude: pt.longitude, elevationM: obs.elevation } } : null;
    };
    const shape = place.shape || "point";
    if (shape === "point") {
      return at({ latitude: place.latitude, longitude: place.longitude },
        !opts.requireFreshElevation && Number.isFinite(place.elevationM) ? place.elevationM : null);
    }
    const geom = placeGeometry(place);
    if (geom.length < 2) return null;
    const F = localFrame(place.latitude, place.longitude);
    const g = geom.map(([la, lo]) => F.xy(la, lo));
    const L = l.points.map((p) => F.xy(p.latitude, p.longitude));
    if (shape === "line") {
      // 橋の上で、線と交わる点。交わらなければ、線に一番近い点
      let start = null;
      for (let j = 0; j + 1 < g.length && !start; j++) {
        for (let k = 0; k + 1 < L.length; k++) {
          const c = segmentCross(g[j], g[j + 1], L[k], L[k + 1]);
          if (c) { start = { j, t: c.t }; break; }
        }
      }
      if (!start) {
        let best = null;
        for (let j = 0; j + 1 < g.length; j++) {
          for (const q of L) {
            const n = nearestOnSegment(q, g[j], g[j + 1]);
            if (!best || n.d < best.d) best = { j, t: n.t, d: n.d };
          }
        }
        start = best;
      }
      // 橋を1本の道のりとして、端から端まで s∈[0,1] で読む
      const seg = [];
      let total = 0;
      for (let j = 0; j + 1 < g.length; j++) {
        const len = Math.hypot(g[j + 1][0] - g[j][0], g[j + 1][1] - g[j][1]);
        seg.push({ j, from: total, len }); total += len;
      }
      const posAt = (s) => {
        const d = s * total;
        const sg = seg.find((x) => d <= x.from + x.len) || seg[seg.length - 1];
        const t = sg.len ? (d - sg.from) / sg.len : 0;
        const a = g[sg.j], b = g[sg.j + 1];
        return F.ll(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      };
      const s0 = total ? (seg[start.j].from + start.t * seg[start.j].len) / total : 0;
      // 橋の上は川面から高いので、標高は交点で1回だけ読む（橋の上の標高タイルは水面のことが多い）
      const p0 = posAt(s0);
      const e0 = elevationAt ? await elevationAt(p0.latitude, p0.longitude) : 0;
      if (!Number.isFinite(e0)) return null;
      const elev = e0 + (place.bridgeM ?? 0);
      let c0 = await at(p0, elev);
      if (!c0) return null;
      if (Math.abs(c0.gap) <= LIMB_EXACT * c0.radius) return c0;
      // 重なる側へ、橋の上を挟み撃ちで詰める
      const ends = [await at(posAt(0), elev), await at(posAt(1), elev)];
      let lo = null, hi = null;
      for (const [s, c] of [[0, ends[0]], [1, ends[1]]]) {
        if (c && Math.sign(c.gap) !== Math.sign(c0.gap)) { lo = { s: s0, c: c0 }; hi = { s, c }; break; }
      }
      if (!lo) {
        const cands = [c0, ...ends].filter(Boolean).sort((x, y) => Math.abs(x.gap) - Math.abs(y.gap));
        return cands[0];
      }
      for (let k = 0; k < 12; k++) {
        const s = lo.s + (hi.s - lo.s) * (lo.c.gap / (lo.c.gap - hi.c.gap));
        const c = await at(posAt(s), elev);
        if (!c) break;
        if (Math.abs(c.gap) <= LIMB_EXACT * c.radius) return c;
        if (Math.sign(c.gap) === Math.sign(lo.c.gap)) lo = { s, c }; else hi = { s, c };
      }
      return Math.abs(lo.c.gap) < Math.abs(hi.c.gap) ? lo.c : hi.c;
    }
    // 面: 線が面の中を通る区間を探し、その中ほどに立つ
    const ring = g;
    let inside = null;
    for (let k = 0; k + 1 < L.length; k++) {
      const hits = [];
      for (let j = 0; j < ring.length; j++) {
        const c = segmentCross(L[k], L[k + 1], ring[j], ring[(j + 1) % ring.length]);
        if (c) hits.push(c.t);
      }
      const a = insidePolygon(L[k], ring), b = insidePolygon(L[k + 1], ring);
      if (a) hits.push(0);
      if (b) hits.push(1);
      if (hits.length >= 2) {
        hits.sort((x, y) => x - y);
        const t = (hits[0] + hits[hits.length - 1]) / 2;
        inside = [L[k][0] + (L[k + 1][0] - L[k][0]) * t, L[k][1] + (L[k + 1][1] - L[k][1]) * t];
        break;
      }
    }
    if (!inside) {
      // 線は面を通らない。面の中で線に一番近い点から始める（標高のずれで本当の線が通ることがある）
      let best = null;
      for (let j = 0; j < ring.length; j++) {
        for (let k = 0; k + 1 < L.length; k++) {
          const n = nearestOnSegment(ring[j], L[k], L[k + 1]);
          if (!best || n.d < best.d) best = { d: n.d, p: ring[j] };
        }
      }
      if (!best) return null;
      inside = best.p;
    }
    let c = await at(F.ll(inside[0], inside[1]));
    if (!c || !c.slope || Math.abs(c.gap) <= LIMB_EXACT * c.radius) return c;
    // 横へ1歩ずつ。天体の通り道の傾きから、ずれ（gap）を消す方位の差を出して、目標のまわりに回す。
    // 中心に入った所で止めず、選んだ縁が先端に触れるまで詰める（それまで半径の半分ずれたまま止めていた。Codex の点検で指摘）
    for (let k = 0; k < 6; k++) {
      const moved = rotateAround(target, c.stand, -c.gap / c.slope);
      if (!insidePolygon(F.xy(moved.latitude, moved.longitude), ring)) break;
      const c2 = await at(moved);
      if (!c2 || Math.abs(c2.gap) >= Math.abs(c.gap)) break;
      c = c2;
      if (Math.abs(c.gap) <= LIMB_EXACT * c.radius) break;
    }
    return c;
  }

  /**
   * 目標の先端まで、地形で見通せるか（建物は見ない）。
   * `elevations(points)` は標高をまとめて返す関数（画面では標高タイル）。
   * 山のすぐ手前だけは目標自身の山腹として除外する。塔は直前まで読む。
   */
  async function lineOfSight(observer, target, opts = {}) {
    target=partTarget(target,opts.partId);
    const g = geometryFrom(observer, target, opts);
    if (!g || !opts.elevations) return null;
    const eye = (observer.elevation ?? 0) + (opts.eyeM ?? 1.5);
    const bearingTo = TR.bearing(observer.latitude, observer.longitude, target.latitude, target.longitude);
    const endSkipKm = opts.endSkipKm ?? (target.kind === "mountain" || target.id === "fuji" ? 1 : 0.01);
    const endKm = g.distanceKm - endSkipKm;
    if (!(endKm > 0.01)) return null;
    // 近距離DEMは1m/5mが使える。300mを空けると土手・切通しを見落とす。
    // 10m〜1kmは10m、1〜5kmは50m、以遠は200m。遠方の範囲も頭打ちにしない。
    const dists = [];
    for (let d = 0.01; d < endKm;) {
      dists.push(d);
      d += d < 1 ? 0.01 : d < 5 ? 0.05 : 0.2;
    }
    dists.push(endKm);
    const pts = dists.map((d) => TR.destination(observer.latitude, observer.longitude, bearingTo, d));
    const elevs = await opts.elevations(pts);
    // 欠けた升目を空と扱うと、そこにある尾根を無視して clear になる。
    if (!Array.isArray(elevs) || elevs.length !== pts.length || Array.from(elevs).some((e) => !Number.isFinite(e))) return null;
    let worst = -90, at = null;
    dists.forEach((d, i) => {
      const e = elevs[i];
      if (!Number.isFinite(e)) return;
      const a = targetAngle(d, eye, e);
      if (a > worst) { worst = a; at = d; }
    });
    const sightAngle = Number.isFinite(opts.maxAngleDeg) ? Math.min(g.angle, opts.maxAngleDeg) : g.angle;
    return { clear: worst < sightAngle - 0.02, marginDeg: sightAngle - worst, blockKm: at };
  }

  /**
   * 目標の方向に、建物が立ちふさがるか（塔の候補地で使う。2026-09-30）。
   * `buildings` は [{ ring: [[緯度, 経度], …], heightM }]（外周と高さ）か、[{ latitude, longitude, radiusM, heightM }]（円）。
   * 立つ位置から目標へ向かう直線が
   * 建物の外周に入る距離を出し、その距離で建物の屋上を見上げる角度と、目標の先端の見上げ角を比べる。
   * **建物の地面は立つ位置と同じとみなす**（街の中の数百m。`urbanHorizon` と同じ前提）。
   * @param {number} eyeAboveGroundM 地面から目までの高さ（橋や土手、展望台の高さを含む）
   */
  function buildingBlock(observer, target, buildings, { partId = null, eyeAboveGroundM = 1.5, maxKm = 1.5 } = {}) {
    target=partTarget(target,partId);
    const g = geometryFrom(observer, target, { partId, eyeM: 1.5 });
    if (!g) return null;
    const F = localFrame(observer.latitude, observer.longitude);
    const brg = TR.bearing(observer.latitude, observer.longitude, target.latitude, target.longitude) * DEG;
    const ux = Math.sin(brg), uy = Math.cos(brg);
    const L = Math.min(maxKm, g.distanceKm - 0.3) * 1000;
    let worst = -90, by = null;
    for (const b of buildings || []) {
      if (!Number.isFinite(b.heightM)) continue;
      // **円で持った建物**（同梱の高い建物。中心・半径）。直線が円に入る距離
      if (!b.ring && Number.isFinite(b.radiusM)) {
        const [cx, cy] = F.xy(b.latitude, b.longitude);
        const along = cx * ux + cy * uy;
        if (along < -b.radiusM || along > L + b.radiusM) continue;
        const perp = Math.abs(cx * uy - cy * ux);
        if (perp > b.radiusM) continue;
        const t = along - Math.sqrt(b.radiusM * b.radiusM - perp * perp);
        if (t < 5 || t > L) continue;                 // 自分が中にいる・目標より先
        const a = Math.atan2(b.heightM - eyeAboveGroundM, t) / DEG;
        if (a > worst) { worst = a; by = { distanceM: Math.round(t), heightM: b.heightM }; }
        continue;
      }
      if (!b.ring || b.ring.length < 3) continue;
      const pts = b.ring.map(([la, lo]) => F.xy(la, lo));
      let entry = null;
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
        // 直線 (t*ux, t*uy) と辺の交点
        const ex = x2 - x1, ey = y2 - y1;
        const den = ux * ey - uy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = (x1 * ey - y1 * ex) / den;
        const u = (x1 * uy - y1 * ux) / den;
        if (u < 0 || u > 1 || t < 5 || t > L) continue;
        if (entry === null || t < entry) entry = t;
      }
      if (entry === null) continue;
      const a = Math.atan2(b.heightM - eyeAboveGroundM, entry) / DEG;
      if (a > worst) { worst = a; by = { distanceM: Math.round(entry), heightM: b.heightM }; }
    }
    return { blocked: worst > g.angle, marginDeg: g.angle - worst, by };
  }

  // ---------------------------------------------------------------- 見え方の図（2026-10-02）
  //
  // 「その日、その場所から目標物を見たとき、太陽・月がどう動いて重なるか」の図の計算（描くのは画面側）。
  // ユーザー「その目標物に対して月、太陽がどのような軌道で動くのかを見たい」。全周の展開図（空の見え方）は
  // 地平線のあたりが潰れて使えなかったので、目標のまわり数度だけを拡大する。Codex と相談して、
  // 方位と高さをそのまま並べず、目標を中心に**見かけの角度を保つ**心射図法で写す。

