  /**
   * **運営の違うサーバーへ1本ずつ同時に聞き、使える最初の返事を使う**（残りは打ち切る）。1つずつ順に聞くと、混んでいる先に当たって
   * 打ち切りまで待ち、3回に2回は取れなかった（2026-10-01 実測。z.overpass は空を返し、overpass-api.de は返らないことがある）。
   * 打ち切りの返事（remark）は使わない。`usable(d)` が偽の返事（空など）も使わない。待つのは全体で timeoutMs まで。取れなければ null。
   *
   * **1台に同時1本**（技術構成「Overpass へ問い合わせるときの決まり」）。overpass-api.de は受付で、裏の z・lz4 へ振り分けるので、
   * z・lz4 と一緒に投げると裏の1台に2本届く。**同時に投げるときは受付を外す**。画面の中でも**問い合わせは1つずつ**（前のが終わってから。
   * 待つあいだに要らなくなったら `wanted()` が偽を返し、投げない）。2026-10-01 に受付と z・lz4 へ同時に投げる作りにして試験を重ね、
   * 翌日 overpass-api.de の3台ともこの回線からの接続を拒否していた（2026-09-30 の遮断と同じ症状）
   */
  let overpassBusy = null;
  async function overpassFirst(q, usable, { endpoint = OVERPASS, fetchImpl, timeoutMs, wanted = null }) {
    while (overpassBusy) await overpassBusy.catch(() => {});
    if (wanted && !wanted()) return null;
    const run = overpassAsk(q, usable, { endpoint, fetchImpl, timeoutMs });
    overpassBusy = run;
    try { return await run; } finally { if (overpassBusy === run) overpassBusy = null; }
  }
  async function overpassAsk(q, usable, { endpoint, fetchImpl, timeoutMs }) {
    const all = Array.isArray(endpoint) ? endpoint : [endpoint];
    const spread = all.filter((u) => !/^https:\/\/overpass-api\.de\//.test(u));
    const list = spread.length && spread.length < all.length ? spread : all;
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = setTimeout(() => ctrl && ctrl.abort(), timeoutMs);
    const ask = async (url) => {
      const res = await fetchImpl(url, {
        method: "POST", signal: ctrl ? ctrl.signal : undefined,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "data=" + encodeURIComponent(q),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json();
      if (!d || d.remark || !Array.isArray(d.elements) || !usable(d)) throw new Error("empty");
      return d;
    };
    try { return await Promise.any(list.map(ask)); }
    catch { return null; }
    finally { clearTimeout(timer); if (ctrl) ctrl.abort(); }
  }

  /**
   * 2点を結ぶ線に掛かる高い建物（OpenStreetMap。高さか階数を持つ minHeightM 以上のもの）。`[{ ring: [[緯度, 経度], …], heightM }]`。
   * 同梱の高い建物の一覧（首都圏）の外で、観測地点から目標が建物で隠れるかを確かめるのに使う（2026-10-02 ユーザー
   * 「その間が建物や地形的に観測地点から目標物がそもそも見えないことってあるよね」）。
   * **空の返事は、道路の数（out count）が入っているときだけ「高い建物は無い」とみなす**（壊れたミラーは何も入れずに返す）。取れなければ null。
   * 打ち切りは 25秒（urbanHorizon と同じ）。大阪の 1.5km の線で返事まで 17〜23秒かかった（2026-10-02 実測）
   */
  async function buildingsAlong(from, to, { widthM = 10, minHeightM = 20, endpoint = OVERPASS, fetchImpl = null, timeoutMs = 25000, wanted = null } = {}) {
    const f = fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!f) return null;
    const line = `around:${widthM},${from.latitude},${from.longitude},${to.latitude},${to.longitude}`;
    const q = `[out:json][timeout:25][maxsize:67108864];(`
      + `way["building"]["height"](${line});way["building"]["building:levels"](${line});`
      + `way["building:part"]["height"](${line});way["man_made"="tower"]["height"](${line});`
      + `);out tags geom;way["highway"](${line});out count;`;
    const roads = (d) => d.elements.some((e) => e.type === "count" && Number(e.tags && e.tags.ways) > 0);
    const d = await overpassFirst(q, (x) => roads(x) || x.elements.some((e) => e.type === "way"), { endpoint, fetchImpl: f, timeoutMs, wanted });
    if (!d) return null;
    const out = [];
    for (const el of d.elements) {
      if (el.type !== "way" || !Array.isArray(el.geometry) || el.geometry.length < 3) continue;
      const h = buildingHeightM(el.tags);
      if (h === null || h < minHeightM) continue;
      out.push({ ring: el.geometry.map((p) => [p.lat, p.lon]), heightM: h });
    }
    return out;
  }

  /**
   * その点に建つ建物（OpenStreetMap）の高さ。輪郭の中に点があるもの、無ければ輪郭が 25m 以内のいちばん近いもの。
   * 高さのタグが無ければ階数から見積もる（estimated: true）。見つからなければ null。
   * 他の目標を地図で置いたとき、建物の高さを自動で入れるのに使う（2026-10-01 ユーザー「建物の高さがわかるなら自動で入力がいいな」）。
   * **必ず打ち切る**（Overpass は返ってこないことがある）
   */
  async function buildingAt(lat, lon, { endpoint = OVERPASS, fetchImpl = null, timeoutMs = 12000 } = {}) {
    const f = fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!f) return null;
    // **輪郭から150mで引き、点が輪郭の中かで決める。** around は輪郭の線との距離なので、25m で引くと
    // 大きな建物（あべのハルカス）の真ん中に置いたとき、線が遠くて引けなかった（2026-10-01 実測）。
    // 大きな建物は relation（外側の輪郭が複数）で載っていることがあるので、それも引く
    const q = `[out:json][timeout:20][maxsize:33554432];(`
      + `way["building"](around:150,${lat},${lon});way["building:part"](around:150,${lat},${lon});`
      + `relation["building"](around:150,${lat},${lon});way["man_made"="tower"](around:150,${lat},${lon});`
      + `);out tags geom;`;
    const d = await overpassFirst(q, (x) => x.elements.length > 0, { endpoint, fetchImpl: f, timeoutMs });
    if (!d) return null;
    let best = null;
    for (const el of d.elements) {
      const h = buildingHeightM(el.tags);
      const qid = el.tags && el.tags.wikidata;
      // way は自分の輪郭、relation は外側の輪郭（複数あれば全部）
      const rings = el.type === "relation"
        ? (el.members || []).filter((m) => m.role === "outer" && Array.isArray(m.geometry)).map((m) => m.geometry)
        : [el.geometry];
      // 高さも階数も無くても、Wikidata の参照があれば候補にする（高さはあとで Wikidata から）
      if ((h === null && !qid) || !rings.length || rings.some((g) => !g || g.length < 3)) continue;
      const dist = rings.some((g) => containsPoint(g, lat, lon)) ? 0
        : Math.min(...rings.flat().map((pt) => distanceKm(lat, lon, pt.lat, pt.lon) * 1000));
      if (dist > 25) continue;
      if (!best || dist < best.distM || (dist === best.distM && (h ?? 0) > (best.heightM ?? 0))) {
        best = { heightM: h, distM: dist, estimated: !(parseFloat(el.tags.height) > 0), name: el.tags.name || "", wikidata: qid || null };
      }
    }
    // 高さのタグが無い（無いか、階数からの見積もりだけ）なら、Wikidata の高さを使う
    if (best && best.estimated && best.wikidata) {
      const wd = await wikidataHeight(best.wikidata, { fetchImpl });
      if (wd && wd.heightM) best = { ...best, heightM: wd.heightM, estimated: false, from: "wikidata" };
    }
    return best && best.heightM ? best : null;
  }

  /// タグから高さ[m]を出す。`height` が無ければ階数から見積もる
  function buildingHeightM(tags) {
    if (!tags) return null;
    const h = parseFloat(String(tags.height ?? "").replace("m", "").trim());
    if (Number.isFinite(h) && h > 0 && h < 700) return h;
    const lv = parseFloat(tags["building:levels"]);
    // 3.5m/階 ＋ 屋上構造物ぶん 2m。**推定値であることを呼び出し側へ返す**
    if (Number.isFinite(lv) && lv > 0 && lv < 200) return lv * 3.5 + 2;
    return null;
  }

  /**
   * 建物が作る地平線（月 §19 の `urban` 層）。
   *
   * **輪郭の頂点ごとに距離を取る。** 重心＋固定幅で近似すると、20m先の1棟が
   * 方位74度ぶんを塗りつぶす。最近傍距離の仰角を建物の方位幅すべてへ当てると、
   * 中央値55度というあり得ない地平線になる（2026-09-14、どちらも実際に踏んだ）。
   *
   * **限界（呼び出し側で利用者へ伝えること）:**
   * - OSM で高さを持つ建物は全体の13%（6地点4041棟の実測）。地域差が大きく
   *   再開発地区は50〜60%、地方都市と郊外は2%。**欠けているぶんは低く出る**
   * - 値そのものが誤っていることがある（東京都庁第一本庁舎は `height=133`、実際243.4m）
   * - **建物の地面の高さを観測者と同じとみなしている。** 斜面では誤差になる
   * - 欠落も誤りも「隠れにくい側」へ倒れるので、**この地平線は下限**
   */
  async function urbanHorizon(observer, {
    radiusM = [1000, 400], step = 1, endpoint = OVERPASS, fetchImpl = null, signal = null,
    timeoutMs = 25000,
  } = {}) {
    if (locationScope(observer) === "area") return null;
    // 半径も段階で試す。混んでいる時間帯は 1km が通らず 300m は 4秒で通る（実測）。
    // **近場だけでも入れたほうが、何も入らないよりずっと真値に近い**（建物は近いほど効く）。
    const radii = Array.isArray(radiusM) ? radiusM : [radiusM];
    if (radii.length > 1) {
      for (const r of radii) {
        const got = await urbanHorizon(observer,
          { radiusM: r, step, endpoint, fetchImpl, signal, timeoutMs });
        if (got) return got;
      }
      return null;
    }
    const R = radii[0];
    const f = fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!f) return null;
    const { latitude: lat, longitude: lon } = observer;
    const eyeAGL = Math.max(0, (observer.elevation ?? 0) - (observer.groundM ?? 0)) || 1.5;

    // **高さを持つものだけをサーバ側で絞る。** 絞らずに半径2kmを引くと Overpass が 504 を返す。
    // 実測（新宿中央公園・半径1km）: 4566件 / 転送 410KB（gzip）。
    //
    // **高さでさらに絞らない。** 転送量は減るが、住宅地の地平線が壊れる（2026-09-14 実測）。
    //
    // | 絞り | 新宿（高層街） | 世田谷（住宅地） |
    // |---|---|---|
    // | 12m超/4階以上 | 取りこぼし 0度・転送 146KB | **459/1440方位が低く出る・最大10.33度** |
    // | 20m超/6階以上 | 6方位・最大2.20度 | 1059/1440方位・最大19.60度 |
    //
    // 高層街では小さい建物が一度も地平線を取らないので絞っても変わらない。
    // 住宅地では2階建てが地平線そのもの。**新宿だけで測っていたら誤った判断をしていた。**
    // **使うメモリを小さく宣言する。** 既定の 512MB は混んでいるとき確保できず、504 で待たされる（2026-09-30）
    const q = `[out:json][timeout:120][maxsize:134217728];(`
      + `way["building"]["height"](around:${R},${lat},${lon});`
      + `way["building"]["building:levels"](around:${R},${lat},${lon});`
      + `way["man_made"="tower"]["height"](around:${R},${lat},${lon});`
      + `);out tags geom;`;

    const endpoints = Array.isArray(endpoint) ? endpoint : [endpoint];
    let data = null;
    for (const url of endpoints) {
      try {
        // **必ず打ち切る。** Overpass は 504 を返さず**そのまま返ってこない**ことがある
        // （2026-09-14、50秒待っても応答なし）。待ち続けると月の行が永久に出ない。
        const res = await f(url, {
          method: "POST",
          signal: signal || (typeof AbortSignal !== "undefined" && AbortSignal.timeout
            ? AbortSignal.timeout(timeoutMs) : undefined),
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(q),
        });
        if (!res.ok) continue;                 // 504/429 は次のミラーへ
        const d = await res.json();
        // Overpass は打ち切っても 200 で返し、`remark` に理由を書く。**黙って使わない**
        if (!d || d.remark || !Array.isArray(d.elements)) continue;
        data = d; break;
      } catch { /* 次のミラーへ */ }
    }
    if (!data) return null;

    const N = Math.round(360 / step);
    // **建物の無い方位は −90（この層は何も言わない）。**
    //
    // 0 にしてはいけない。高い場所では地平線が 0度より下がる（東京タワー150mで −0.4度）。
    // 建物層に 0 を置くと `combinedHorizon` の max がそれを拾い、**下がった地平線を潰す**。
    //
    // ただし **この層だけで地平線を作ってはいけない。** −90 が大半を占めるので
    // 月が常に地平線の上と判定される。実際そうなり、芝公園の月の出が
    // 暦より 343分早い 2:38 と出た（2026-09-14）。
    // 必ず地形（取れなければ平らな 0）と重ねて使う。
    const prof = new Array(N).fill(-90);
    let used = 0, estimated = 0, tallest = null;

    for (const el of data.elements) {
      const h = buildingHeightM(el.tags);
      const g = el.geometry;
      if (h === null || !g || g.length < 3) continue;

      const pts = g.map((pt) => [bearing(lat, lon, pt.lat, pt.lon),
                                 distanceKm(lat, lon, pt.lat, pt.lon) * 1000]);
      // **自分が立っている建物は地平線にしない**（屋上や展望台は目の高さで表す）。
      // 頂点との距離だけで判定すると、大きな建物の中では壁が全周を囲む。
      // 富士市の代表点は富士市役所（37m）の輪郭の内側・頂点まで22mで、
      // 全周が 38〜53度に塞がり、14日とも月が出ないと判定された（2026-09-17）。
      //
      // **高い所に立つときは、輪郭の外側でも「その建物」のことがある。**
      // 座標は建物の中心とは限らない。スカイツリーの天望回廊（地上450m）で、
      // 輪郭まで29mのスカイツリー本体（634m）が方位0度を **81度** 塞いでいた
      // （2026-09-28 実測）。地上450mに立っていて29m先に634mの構造物があるなら、
      // それは自分が入っている建物。**目の高さに応じて近傍を広げる。**
      const near = Math.min(...pts.map((x) => x[1]));
      const ownStructure = near < Math.max(2, eyeAGL * 0.2) && h > eyeAGL;
      if (near < 2 || ownStructure || containsPoint(g, lat, lon)) continue;
      if (el.tags && el.tags.height === undefined) estimated++;
      used++;

      for (let i = 0; i < pts.length; i++) {
        const [b1, d1] = pts[i], [b2, d2] = pts[(i + 1) % pts.length];
        let db = ((b2 - b1 + 540) % 360) - 180;
        if (Math.abs(db) > 90) continue;      // 観測者を囲む異常な形
        const n = Math.max(1, Math.ceil(Math.abs(db) / step));
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          const b = ((b1 + db * t) % 360 + 360) % 360;
          const d = d1 + (d2 - d1) * t;
          if (d < 2) continue;
          const a = Math.atan2(h - eyeAGL, d) / DEG;
          const idx = Math.round(b / step) % N;
          if (a > prof[idx]) {
            prof[idx] = a;
            if (!tallest || a > tallest.angleDeg) {
              tallest = { angleDeg: a, name: el.tags?.name || null,
                          heightM: h, distanceM: Math.round(d), azimuth: b };
            }
          }
        }
      }
    }
    if (!used) return null;
    const profile = prof.map((v, i) => ({ azimuth: i * step, horizonAngleDeg: v }));
    profile.meta = { buildings: used, estimatedHeights: estimated, radiusM: R, tallest };
    return profile;
  }

