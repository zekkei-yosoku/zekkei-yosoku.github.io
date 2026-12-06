  const B = global.AstroNotesBodies || (typeof require !== "undefined" ? require("./astronotes-bodies.js") : null);
  const ATM=global.AstroNotesAtmosphere||(typeof require!=="undefined"?require("./astronotes-atmosphere.js"):null);
  const ridgeInverse=TR.inverse,ridgePrepareRegion=TR.prepareInverseRegion,ridgeElevationAngle=A.targetElevationAngle,ridgeTargetK=ATM?.targetK;
  const targetAngle=(...args)=>A.targetElevationAngle(...args,{k:ATM?ATM.targetK():7/6});
  const limbAltitude=(s,sign)=>ATM?ATM.limbAltitude(s,sign):s.apparentAltitude-sign*s.angularRadius;
  const bodyAt = (body, ms, obs) => B ? B.state(body, ms, obs) : (body === "moon" ? A.moon(ms, obs) : body === "sun" ? A.sun(ms, obs) : (() => { throw new Error("天体計算が未読込です"); })());
  const directionAt = (body, ms, obs) => B?.direction ? B.direction(body, ms, obs) : bodyAt(body, ms, obs);
  const extended = body => body !== "sun" && body !== "moon";
  const DEG = Math.PI / 180;

  /**
   * その日、天体の見かけの高度が `alt` を通る時刻。
   * @param {string} side "set"=下降中 / "rise"=上昇中
   */
  function altitudeCrossing(body, dayMs, obs, alt, side, stepMs = 120000, sign = 0) {
    return crossingTime(dayMs, alt, side, stepMs, t => limbAltitude(bodyAt(body, t, obs), sign));
  }
  function crossingTime(dayMs, alt, side, stepMs, altitude, samples = null) {
    let prev = null;
    for (let i = 0, t = dayMs; t <= dayMs + 86400000; i++, t += stepMs) {
      const cur = samples ? (samples[i] ??= altitude(t)) : altitude(t);
      if (prev !== null) {
        const falling = cur < prev.alt;
        const crossed = (prev.alt - alt) * (cur - alt) <= 0;
        if (crossed && ((side === "set" && falling) || (side === "rise" && !falling))) {
          let lo = prev.t, hi = t, loDiff = prev.alt - alt;
          for (let i = 0; i < 30; i++) {
            const mid = (lo + hi) / 2;
            const d = altitude(mid) - alt;
            if (d * loDiff > 0) { lo = mid; loDiff = d; } else hi = mid;
          }
          return (lo + hi) / 2;
        }
      }
      prev = { t, alt: cur };
    }
    return null;
  }

  /**
   * 距離 d の観測点を1つ解く。
   * @param {function} elevationAt  (lat, lon) => 標高[m]（省略可。既定は 0m）
   */
  async function solvePoint(target, body, dayMs, distanceKm, side, opts = {}, batch = null) {
    target=partTarget(target,opts.partId);
    const { eyeM = 1.5, elevationAt = null, rounds = 3, heightM = null, limb = "center" } = opts;
    const topM = heightM !== null ? heightM : (partOf(target, opts.partId) || {}).m;
    if (!Number.isFinite(topM)) return null;
    const sign = limbById(limb).sign;
    let guess = { latitude: target.latitude, longitude: target.longitude };
    let obsM = 0, at = null, azimuth = null, alpha = null;
    let back = null;   // 目標から見た観測点の方位
    for (let i = 0; i < rounds; i++) {
      if (opts.isCurrent && !opts.isCurrent()) return null;
      if (elevationAt) {
        const e = await elevationAt(guess.latitude, guess.longitude);
        if (opts.isCurrent && !opts.isCurrent()) return null;
        if (Number.isFinite(e)) obsM = e;
      }
      const pause = batch?.cooperate?.();
      if (pause) {
        await pause;
        if (opts.isCurrent && !opts.isCurrent()) return null;
      }
      const obs0 = { latitude: guess.latitude, longitude: guess.longitude, elevation: obsM + eyeM };
      // その高さを見上げる角度。乗せる／隠れるは、天体の半径ぶんずらした高度を狙う
      const base = targetAngle(distanceKm, obsM + eyeM, topM);
      // 少しずらす（2026-10-20）: opts.shift = [右, 上]（天体の直径を1とする）。直径はその日の値で直す
      const shift = Array.isArray(opts.shift) ? opts.shift : null;
      const direction = batch ? directionAt : bodyAt;
      const diameter = shift ? 2 * direction(body, at ?? dayMs + 43200000, obs0).angularRadius : 0;
      alpha = base + (shift ? shift[1] * diameter : 0);
      // Every distance starts at the same coordinates. Reuse exact samples when height also matches.
      let samples = null;
      if (batch && i === 0) {
        const key = obs0.elevation;
        samples = batch.initial.get(key);
        if (!samples && batch.initial.size < 16) batch.initial.set(key, samples = []);
      }
      at = crossingTime(dayMs, alpha, side, 120000, t => limbAltitude(direction(body, t, obs0), sign), samples);
      if (at === null) return null;
      const st = direction(body, at, obs0);
      // 天体を目標の右へ x 度ずらすには、目標の方位を x / cos(高度) だけ左に置く
      azimuth = shift ? st.azimuth - shift[0] * diameter / Math.cos(alpha * DEG) : st.azimuth;
      // 観測者から見て天体（＝目標）が方位 azimuth にある。
      //
      // **「目標から見て反対の方位」に置くだけでは、観測者から見た目標の方位は azimuth にならない。**
      // 球の上では、行きの方位と帰りの方位が子午線の収束ぶん（経度差×sin緯度）ずれる。
      // 富士山から東へ80kmで 0.44°＝太陽の半径（0.27°）より大きく、線が横に 0.6km ずれていた
      // （2026-09-30。高尾山で線が 0.2〜0.6km 外れていた原因）。
      // 観測者から目標を見た方位が azimuth になるまで、置く方位を直す
      if (back === null) back = (azimuth + 180) % 360;
      for (let k = 0; k < 4; k++) {
        guess = TR.destination(target.latitude, target.longitude, back, distanceKm);
        const seen = TR.bearing(guess.latitude, guess.longitude, target.latitude, target.longitude);
        const miss = ((azimuth - seen + 540) % 360) - 180;
        if (Math.abs(miss) < 1e-6) break;
        back = (back + miss + 360) % 360;
      }
    }
    const obs = { latitude: guess.latitude, longitude: guess.longitude, elevation: obsM + eyeM };
    const st = bodyAt(body, at, obs);
    return {
      latitude: guess.latitude, longitude: guess.longitude,
      at, distanceKm, elevationM: obsM, targetTopM: topM, limb,
      azimuth: st.azimuth, altitude: st.apparentAltitude,
      radius: st.angularRadius,
      illuminated: body === "moon" ? st.illuminatedFraction : null,
      sunAltitude: body === "sun" ? null : body === "moon" ? bodyAt("sun",at,obs).apparentAltitude : A.sun(at, obs).geometricAltitude,
    };
  }

  /**
   * 線を引く距離の範囲。**目標の高さで決まる。**
   * 高さ h を見上げる角度は距離で決まるので、使える角度の帯（約20°〜0.5°）を距離に直す。
   * 60mの避雷針を120km先から見上げても地平線の下で、3776mの富士山を8km先から
   * 見上げるのは山の中腹。同じ距離を全部の目標に当てると、どちらかが無駄になる。
   * 遠い端は 2026-10-02 まで 1° だった（シンデレラ城で3km）。城の 3.7km 先の候補地が線の先に浮いていて（ユーザー「地図上の線が届いてないね」）、
   * ユーザーの城と満月の写真も見上げ 0.98°（2.85km）と 1° の端ぎりぎりから撮れているので、0.5° にした（城で6km、スカイツリーで73km）
   */
  function lineRange(topM) {
    const near = Math.max(0.3, (topM / 1000) / Math.tan(20 * Math.PI / 180));
    const far = Math.min(150, (topM / 1000) / Math.tan(0.5 * Math.PI / 180));
    return { minKm: Math.round(near * 10) / 10, maxKm: Math.round(far) };
  }

  /**
   * 数をかぎって同時に走らせる。
   * 1点ずつ順番に待つと、標高タイルの往復（1枚55ms・実測）がそのまま積み上がる
   * （富士山の線で88枚＝4.2秒）。かといって全部いっぺんに投げると
   * 国土地理院へ一度に88本の要求が飛ぶ。**6本ずつ**にして両方を避ける。
   */
  async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    const worker = async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return out;
  }

  /**
   * 線を解く距離の並び。**等間隔ではなく、近いほど細かく取る。**
   * 線は近いほど強く曲がる（見上げ角が急に変わるので、天体の方位も急に変わる）。
   * 等間隔だと、その曲がる区間が数点しか無くて折れ線に見える。
   */
  function lineDistances(minKm, maxKm, count = 36) {
    const r = (maxKm / minKm) ** (1 / (count - 1));
    return Array.from({ length: count }, (_, i) => minKm * r ** i);
  }

  /**
   * その日の線。距離を変えながら観測点を並べる。
   * 距離を渡さなければ、目標の高さから決める（`lineRange`）。
   * @returns {Promise<{side:string, points:Array}>[]} 日の出側・日の入側それぞれ
   */
  async function line(target, body, dayMs, opts = {}) {
    const auto = lineRange(((partOf(target, opts.partId) || {}).m) || 0);
    const { minKm = auto.minKm, maxKm = auto.maxKm, stepKm = null, sides = ["rise", "set"] } = opts;
    const dists = stepKm
      ? Array.from({ length: Math.floor((maxKm - minKm) / stepKm) + 1 }, (_, i) => minKm + i * stepKm)
      : lineDistances(minKm, maxKm);
    const out = [], batch = { initial: new Map(), cooperate: opts.cooperate };
    for (const side of sides) {
      if (opts.isCurrent && !opts.isCurrent()) return [];
      const solved = await mapLimit(dists, 6,
        (d) => solvePoint(target, body, dayMs, d, side, opts, batch));
      if (opts.isCurrent && !opts.isCurrent()) return [];
      // 地平線より下、または天体が出ていない側は線にならない
      let points = solved.filter((p) => p && p.altitude > -1).map((p) => ({ ...p, side }));
      // **1点ごとの凹凸で線を蛇行させない。**
      // 谷と尾根では立つ標高が 1500m 違い、そのぶん山頂の見上げ角も変わるので、
      // 生の標高で1点ずつ解くと隣の点どうしで方位が行き来する（実測: ±1°＝50kmで約900m）。
      // 標高をならしてから解き直す。**その方向のおおよその地面の高さ**で引いた線になる。
      if (points.length >= 3 && opts.elevationAt && opts.smooth !== false) {
        points = await smoothLine(target, body, dayMs, side, points, opts, batch);
      }
      if (points.length >= 2) out.push({ side, points });
    }
    return out;
  }

  /// 標高をならして解き直す。窓は前後 `smoothWindow` 点（両端は在るぶんだけ）
  async function smoothLine(target, body, dayMs, side, points, opts, batch) {
    const w = Number.isFinite(opts.smoothWindow) ? opts.smoothWindow : 5;
    const raw = points.map((p) => p.elevationM);
    const solved = await mapLimit(points, 6, async (pt, i) => {
      const lo = Math.max(0, i - w), hi = Math.min(raw.length - 1, i + w);
      const win = raw.slice(lo, hi + 1);
      const m = win.reduce((a, b) => a + b, 0) / win.length;
      const p = await solvePoint(target, body, dayMs, pt.distanceKm, side,
        { ...opts, elevationAt: () => m }, batch);
      return p && p.altitude > -1 ? { ...p, side, groundM: raw[i] } : null;
    });
    const out = solved.filter(Boolean);
    return out.length >= 2 ? out : points;
  }

  /// 観測地点から見た目標の幾何（方位と見上げ角）。**地形は見ない**（線と一覧の両方で使う素の値）
  function geometryFrom(observer, target, opts = {}) {
    target=partTarget(target,opts.partId);
    const { eyeM = 1.5, partId = null, heightM = null } = opts;
    const topM = heightM !== null ? heightM : (partOf(target, partId) || {}).m;
    if (!Number.isFinite(topM)) return null;
    const {km:distanceKm,azimuth} = TR.inverse(observer.latitude, observer.longitude, target.latitude, target.longitude);
    return {
      distanceKm,
      azimuth,
      angle: targetAngle(distanceKm, (observer.elevation ?? 0) + eyeM, topM),
      topM,
    };
  }

  // The eager ridge evaluated every point under one synchronous set of
  // providers and refraction settings. A lazy ridge must retain that same set,
  // even if a later cooperative yield lets the UI change those settings.
  function prepareRidgeObserver(observer) {
    if (this?.geometryFrom !== geometryFrom || this.rimPoints !== rimPoints || TR.inverse !== ridgeInverse || !ridgePrepareRegion || TR.prepareInverseRegion !== ridgePrepareRegion ||
        A.targetElevationAngle !== ridgeElevationAngle || ATM?.targetK !== ridgeTargetK) return null;
    const latitude=observer?.latitude,longitude=observer?.longitude,elevation=observer?.elevation??0,eyeM=observer?.eyeM??1.5;
    if (![latitude,longitude,elevation,eyeM].every(Number.isFinite)) return null;
    const origin=ridgePrepareRegion.call(TR,[{latitude,longitude}]),k=ATM?ridgeTargetK():7/6;
    if (!origin || Math.abs(latitude)<1 || Math.abs(latitude)>85 || !(Number.isFinite(k)&&k>0)) return null;
    return Object.freeze({
      inverse:ridgeInverse,
      cacheKey:Object.freeze([latitude,longitude,elevation,eyeM,k]),
      bearingIntervals:region=>origin.bearingIntervalsTo(region),
      geometry:anchor=>{
        if (![anchor?.latitude,anchor?.longitude,anchor?.heightM].every(Number.isFinite)) return null;
        const {km:distanceKm,azimuth}=ridgeInverse(latitude,longitude,anchor.latitude,anchor.longitude);
        return {distanceKm,azimuth,angle:ridgeElevationAngle(distanceKm,elevation+eyeM,anchor.heightM,{k}),topM:anchor.heightM};
      },
    });
  }

