  /**
   * 地平線を**種類ごとに持って、重ねる**（月 §19）。
   *
   * 初期版で見るのは地形だけ。だが「建物で隠れている」と「山で隠れている」は
   * 利用者にとって別の話で、直し方も違う（前者は少し歩けば解決する）。
   * 後から建物を足せるよう、最初から分けておく。
   *
   *   terrain … DEM から測った地形
   *   urban   … 建物・鉄塔など（OpenStreetMap。具体的な観測地点で使用）
   *   user    … 利用者が現地で測って登録したもの（月 §20 UserHorizonProfile。**未実装**）
   */
  /// 平らな地平線のプロファイル。地形が測れなかったときの下敷きに使う
  function flatProfile(step = 1) {
    const out = [];
    for (let a = 0; a < 360; a += step) out.push({ azimuth: a, horizonAngleDeg: 0 });
    return out;
  }

  function combinedHorizon(layers) {
    const fns = Object.entries(layers)
      .filter(([, v]) => v && v.length)
      .map(([name, prof]) => [name, horizonFunction(prof)]);
    const f = (az) => {
      let best = -90, by = null;
      for (const [name, fn] of fns) { const v = fn(az); if (v > best) { best = v; by = name; } }
      return best;
    };
    f.detail = (az) => {
      const out = {};
      let best = -90, by = null;
      for (const [name, fn] of fns) { const v = fn(az); out[name] = v; if (v > best) { best = v; by = name; } }
      return { angleDeg: best, blockedBy: by, layers: out };
    };
    f.layers = Object.keys(layers).filter((k) => layers[k] && layers[k].length);
    return f;
  }

  /**
   * 測った地平線から「方位 → 高さ」の関数を作る。**間は線形で埋める。**
   * 月の方位は連続的に変わるので、測った方位に無い値も要る（月 §14）。
   */
  function horizonFunction(profile) {
    if (!profile || !profile.length) return () => 0;
    const pts = [...profile].sort((a, b) => a.azimuth - b.azimuth);
    return (az) => {
      const x = ((az % 360) + 360) % 360;
      let lo = pts[pts.length - 1], hi = pts[0];
      for (let i = 0; i < pts.length; i++) {
        if (pts[i].azimuth <= x) lo = pts[i];
        if (pts[i].azimuth >= x) { hi = pts[i]; break; }
      }
      if (lo === hi) return lo.horizonAngleDeg;
      let span = hi.azimuth - lo.azimuth; if (span < 0) span += 360;
      let off = x - lo.azimuth; if (off < 0) off += 360;
      if (span === 0) return lo.horizonAngleDeg;
      const t = off / span;
      return lo.horizonAngleDeg * (1 - t) + hi.horizonAngleDeg * t;
    };
  }

  /**
   * 対象へ向かう視線上の地形を取る（富士 §19「Terrain LOS」）。
   * 方位ひとつなので**密に取れる**。
   */
  async function profileToward(observer, target, opts = {}) {
    const az = bearing(observer.latitude, observer.longitude, target.latitude, target.longitude);
    const total = distanceKm(observer.latitude, observer.longitude, target.latitude, target.longitude);
    // 100点に収まる刻みにする（1リクエストで済ませる）
    const step = opts.step ?? Math.max(0.09, total / (MAX_POINTS - 1));
    const dists = stepsFor({ maxKm: total * 0.999, step });
    const pts = dists.map((d) => destination(observer.latitude, observer.longitude, az, d));
    const elevs = await elevations(pts, { ...opts, from: observer });
    return {
      azimuth: az,
      totalKm: total,
      stepKm: step,
      profile: dists.map((d, i) => ({ distanceKm: d, elevationM: elevs[i] }))
                    .filter((p) => p.elevationM !== null && p.elevationM !== undefined),
    };
  }

