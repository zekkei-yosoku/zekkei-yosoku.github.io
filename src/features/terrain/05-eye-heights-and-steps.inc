  /**
   * 目の高さの目安（富士 §8「ObserverHeightAGLが不明な場合」）。
   *
   * **推測で決め打ちしない。** 利用者が選べる形にして、選ばなければ「立った目線」。
   * 展望台やビルの上では地面の標高だけでは足りず、ここが数十〜数百m効く。
   */
  const EYE_HEIGHT_PRESETS = [
    { key: "standing", label: "地面に立って", m: 1.5 },
    { key: "car",      label: "車の中から", m: 1.2 },
    { key: "roof2",    label: "2階・低い展望台", m: 5 },
    { key: "roof5",    label: "5階建ての屋上", m: 15 },
    { key: "tower50",  label: "50m ほどの展望台", m: 50 },
    { key: "tower100", label: "100m ほどの展望台", m: 100 },
    { key: "tower150", label: "150m ほどの展望台", m: 150 },
    { key: "tower250", label: "250m ほどの展望台", m: 250 },
    { key: "tower350", label: "350m 以上の展望台", m: 350 },
  ];

  /**
   * 観測者の目の高さを決める（富士 §7・§8）。
   *
   *   目の高さ = 地面の標高（DEM）+ 立っている高さ
   *
   * **地面の標高は DEM から取る。手入力の数字を使わない。**
   * 食い違うと、すぐ脇に幻の壁が立つか、逆に無い視界が開ける。
   * 2026-09-14 に河口湖の座標で 172m ずれ、100m先に 50度の壁ができて
   * 「富士山がまったく見えない」と出た。
   *
   * 手入力の値は「DEM と大きく違わないか」の確認にだけ使う。
   *
   * @param {number} eyeHeightAGL 地面からの目の高さ[m]。展望台やビルならその高さ
   */
  async function resolveObserver(latitude, longitude, { eyeHeightAGL = 1.5, statedElevation = null, ...opts } = {}) {
    const [ground] = await elevations([{ latitude, longitude }], opts);
    if (ground === null || ground === undefined) {
      if (statedElevation === null) throw new Error("地面の標高が取れませんでした");
      return { latitude, longitude, groundM: statedElevation, eyeHeightAGL,
               elevation: statedElevation + eyeHeightAGL, source: "手入力（DEMが取れず）", mismatchM: null };
    }
    const mismatch = statedElevation === null ? null : Math.round(statedElevation - ground);
    return {
      latitude, longitude, groundM: ground, eyeHeightAGL,
      elevation: ground + eyeHeightAGL,
      source: "DEM",
      mismatchM: mismatch,
      // 大きくずれていたら座標を疑う。**黙って進めない**
      warning: mismatch !== null && Math.abs(mismatch) > 30
        ? `手入力の標高 ${statedElevation}m と DEM の ${Math.round(ground)}m が ${Math.abs(mismatch)}m 違います。座標を確かめてください`
        : null,
    };
  }

  /**
   * 見る距離の刻み。
   *
   * **近いほど細かく。** 500m の丘でも 10km なら 2.8度で、100km 先の富士山（1.8度）を隠す。
   * 近くを粗く見ると地平線を取り違える。遠方は「高い山がそこにあるか」だけなので粗くてよい。
   *
   * 既定は22点。**細い尾根は取りこぼし得る**（DEM 90m に対して間隔が広い区間がある）。
   * 精度が要る用途（富士山への視線）は `step` を指定して等間隔で密に取る。
   */
  const DEFAULT_STEPS = [0.1, 0.2, 0.35, 0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 7, 9,
                         12, 16, 20, 26, 33, 42, 55, 70, 100];

  function stepsFor({ maxKm = 100, step = null } = {}) {
    if (step) {
      const out = [];
      for (let d = step; d <= maxKm + 1e-9; d += step) out.push(Number(d.toFixed(4)));
      return out;
    }
    return DEFAULT_STEPS.filter((d) => d <= maxKm);
  }

  /**
   * 指定した方位の地平線の高さ（度）を測る。
   * @param {object} observer { latitude, longitude, elevation }（elevation は m）
   * @param {number[]} azimuths 測る方位
   */
  async function measureHorizon(observer, azimuths, opts = {}) {
    const dists = stepsFor(opts);
    const points = [];
    for (const az of azimuths) {
      for (const d of dists) points.push(destination(observer.latitude, observer.longitude, az, d));
    }
    const elevs = await elevations(points, { ...opts, from: observer });

    const result = [];
    let i = 0;
    for (const az of azimuths) {
      let best = { angle: -90, distanceKm: null, elevationM: null };
      for (const d of dists) {
        const e = elevs[i++];
        if (e === null || e === undefined) continue;
        const a = A.targetElevationAngle(d, observer.elevation ?? 0, e, opts);
        if (a > best.angle) best = { angle: a, distanceKm: d, elevationM: e };
      }
      // 地形が観測者より低いだけなら、地平線は「海の地平線」まで下がる
      const seaHorizon = -A.targetElevationAngle(
        A.horizonDistanceKm(Math.max(0, observer.elevation ?? 0), opts), observer.elevation ?? 0, 0, opts);
      result.push({
        azimuth: az,
        horizonAngleDeg: Math.max(best.angle, -Math.abs(seaHorizon)),
        byDistanceKm: best.distanceKm,
        byElevationM: best.elevationM,
        samples: dists.length,
      });
    }
    return result;
  }

