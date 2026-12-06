  // ---------------------------------------------------------------- 標高タイル
  /*
   * 国土地理院の標高タイル（dem_png）。**1リクエストで 256x256 = 65536点。**
   * Open-Meteo の標高API（1回100点）より桁が3つ多い。CORS も開いている
   * （`access-control-allow-origin: *` を実測確認）。
   *
   * **日本国内だけ。** 外はこれまでどおり Open-Meteo を使う。
   * 出典表示が要る: 国土地理院「標高タイル」
   */
  const GSI_TILE = "https://cyberjapandata.gsi.go.jp/xyz/dem_png";
  const JAPAN = { minLat: 20, maxLat: 46, minLon: 122, maxLon: 154 };
  const inJapan = (lat, lon) =>
    lat >= JAPAN.minLat && lat <= JAPAN.maxLat && lon >= JAPAN.minLon && lon <= JAPAN.maxLon;

  const tileXf = (lon, z) => (lon + 180) / 360 * 2 ** z;
  const tileYf = (lat, z) => {
    const r = lat * DEG;
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z;
  };
  /// 画素の RGB を標高[m]へ。(128,0,0) は「標高なし」（国土地理院の仕様）
  function pixelToElevation(r, g, b) {
    if (r === 128 && g === 0 && b === 0) return null;
    const x = r * 65536 + g * 256 + b;
    return x < 8388608 ? x * 0.01 : (x - 16777216) * 0.01;
  }

  // 標高タイルの保存。**国土地理院は Cache-Control を返さない**（`last-modified` と
  // `etag` だけ）。放っておくと読み直しのたびに再検証の往復が入る。地形は変わらないので
  // こちらで持つ。1枚65536点ぶんで、線1本に88枚使う（実測）。
  const DEM_CACHE = "sorami-dem-v1";
  const DEM_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  // 1枚 約80〜110KB（2026-10-05 実測。以前の「20KB」は誤り）。最も精度の高い層と近くの細かいズームにしてから、
  // 1地点で月の地平線・候補地の見通し・富士山の稜線を合わせて約300枚になるので、5地点ぶん持つ（約150MB）
  const DEM_MAX = 1600;
  const DEM_AT = "x-sorami-at";              // 使う場所より前に置く（後ろだと TDZ）
  const DEM_MISSING = "x-sorami-missing";    // タイルの無い区画（404）の印
  const demStore = () => (typeof caches !== "undefined" && caches && typeof caches.open === "function"
    ? caches : null);

  /// PNG のバイト列を画素へ。`createImageBitmap` が無ければ諦めて Image の道に落とす
  async function decodeTile(blob) {
    if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    const data = ctx.getImageData(0, 0, bmp.width, bmp.height);
    if (bmp.close) bmp.close();
    return data;
  }

  /// Image で読む道。保存領域が使えない環境ぶんの受け皿
  function loadTileByImage(url) {
    return new Promise((resolve) => {
      if (typeof Image === "undefined" || typeof document === "undefined") { resolve(null); return; }
      const img = new Image();
      let finished = false;
      const finish = (value) => { if (!finished) { finished = true; clearTimeout(timer); resolve(value); } };
      const timer = setTimeout(() => finish(null), TILE_TIMEOUT_MS);
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = img.width; c.height = img.height;
          const ctx = c.getContext("2d", { willReadFrequently: true });
          ctx.drawImage(img, 0, 0);
          finish(ctx.getImageData(0, 0, img.width, img.height));
        } catch { finish(null); }        // 汚染された canvas 等。**落とさない**
      };
      img.onerror = () => finish(null);  // 海など、タイルの無い区画は 404
      img.src = url;
    });
  }

  const tiles = new Map(), pendingTiles = new Map();
  const tileAvailability = new WeakMap();
  const TILE_MEM = 240;                      // 手元に持つ画素（1枚 約260KB）。古いものから手放し、要れば保存領域から読み直す
  // 標高タイルの無い升目（404＝陸の無い外洋）。水の判定で、海と分かっている所へ水域タイルを取りに行かないために憶える
  const demMissing = new Set();
  /*
   * タイルの通信は同時に数枚まで。時間切れは本文の受信まで含めて、順番が来てから数える。
   * 2026-10-31 まで制限が無く、低速回線（1.6Mbps）では77枚が同時に流れて本文の途中で8秒を超えた。
   * 地平線の測定ごと失敗して、富士山の行が出ず、月は平らな地平線のままになっていた。
   */
  const TILE_PARALLEL = 8;
  const TILE_TIMEOUT_MS = 20000;
  let tileActive = 0;
  const tileWaiting = [];
  async function tileLimited(fn) {
    while (tileActive >= TILE_PARALLEL) await new Promise((ok) => tileWaiting.push(ok));
    tileActive++;
    try { return await fn(); } finally { tileActive--; const next = tileWaiting.shift(); if (next) next(); }
  }
  /// タイルを1枚読む。**同じタイルは二度取りに行かない**（この画面でも、次に開いたときも）。
  /// layer は国土地理院の標高タイルの種類（既定は10mメッシュの dem_png）
  function loadTile(z, x, y, layer = "dem_png", strict = false) {
    const key = layer === "dem_png" ? `${z}/${x}/${y}` : `${layer}/${z}/${x}/${y}`;
    if (tiles.has(key)) return tiles.get(key);
    if (pendingTiles.has(key)) return pendingTiles.get(key);
    const url = `${GSI_TILE.replace(/dem_png$/, layer)}/${z}/${x}/${y}.png`;
    const availability={missing:false,verified:false};
    // Image success confirms this exact layer. Image failure never confirms 404.
    const verifiedImage=async(url)=>{const image=await loadTileByImage(url);if(image)availability.verified=true;return image;};
    const p = (async () => {
      const store = demStore();
      let cache = null;
      if (store) {
        try {
          cache = await store.open(DEM_CACHE);
          const hit = await cache.match(url);
          const at = hit ? Number(hit.headers.get(DEM_AT)) : NaN;
          if (hit && Date.now() - at < DEM_TTL_MS && Date.now() >= at) {
            // **海など、タイルの無い区画も憶えておく。** 開くたびに同じ升目へ取りに行って
            // 404 を並べていた（2026-09-30 総点検。ねらうの線が相模湾・東京湾の上を通るたびに十数枚）
            if (hit.headers.get(DEM_MISSING)) { availability.missing=true;demMissing.add(key); return null; }
            const img = await decodeTile(await hit.blob());
            if (img) { availability.verified=true;return img; }
          }
        } catch { cache = null; }       // 保存領域が使えなくても、取得は止めない
      }
      if (typeof fetch !== "function" || (!cache && !strict)) return tileLimited(() => verifiedImage(url));
      return tileLimited(async () => {
      let res = null;
      try { res = await fetch(url, { mode: "cors", signal: global.AbortSignal?.timeout(TILE_TIMEOUT_MS) }); }
      catch (e) {
        // 時間切れはタイルが無いのとは違う。下の層へ落とすと粗い値で測り、富士山の見え方として憶えてしまう
        if (e?.name === "TimeoutError") throw e;
        return verifiedImage(url);
      }
      if (!res.ok) {                    // 海など、タイルの無い区画は 404
        if (res.status === 404) {
          availability.missing=true;
          demMissing.add(key);
          try {
            await cache.put(url, new Response("", { status: 200,
              headers: { [DEM_MISSING]: "1", [DEM_AT]: String(Date.now()) } }));
          } catch { /* 憶えられなくても、今回は海として返す */ }
        }
        return null;
      }
      const blob = await res.blob();
      let img = await decodeTile(blob);
      if(!img){
        if(!strict)return verifiedImage(url);
        // HTTP 200 is confirmed. Decode those exact bytes through a local blob
        // when ImageBitmap is unavailable; do not issue an unverified image GET.
        if(typeof global.URL?.createObjectURL==='function'){
          let local;
          try{local=global.URL.createObjectURL(blob);img=await loadTileByImage(local);}
          catch{/* Keep the legacy Image retry if local blob decoding is unavailable. */}
          finally{if(local)global.URL.revokeObjectURL(local);}
        }
        if(!img)return verifiedImage(url);
      }
      availability.verified=true;
      try {
        await cache.put(url, new Response(blob, { status: 200,
          headers: { "content-type": "image/png", [DEM_AT]: String(Date.now()) } }));
        pruneDemCache(cache);
      } catch { /* 容量超過など。使い回せないだけで、今回の結果は返す */ }
      return img;
      });
    })();
    tileAvailability.set(p,availability);
    // 未完了の読取は容量制限で捨てない。同じタイルの別利用者も同じPromiseを待つ。
    pendingTiles.set(key, p);
    p.then(image => {
      availability.image = image;
      if (pendingTiles.get(key) === p) pendingTiles.delete(key);
      tiles.set(key, p);
      while (tiles.size > TILE_MEM) tiles.delete(tiles.keys().next().value);
    }, () => {
      // 失敗を憶えず、次の測定で再試行できるようにする。
      if (pendingTiles.get(key) === p) pendingTiles.delete(key);
    });
    return p;
  }

  /// 古いものから消す。放っておくと地点を変えるたびに増え続ける
  let demPruning = false;
  async function pruneDemCache(cache) {
    if (demPruning) return;
    demPruning = true;
    try {
      const keys = await cache.keys();
      if (keys.length <= DEM_MAX) return;
      const aged = [];
      for (const req of keys) {
        const r = await cache.match(req);
        aged.push({ req, at: r ? Number(r.headers.get(DEM_AT)) || 0 : 0 });
      }
      aged.sort((a, b) => a.at - b.at);
      for (const x of aged.slice(0, aged.length - DEM_MAX)) await cache.delete(x.req);
    } catch { /* 掃除は補助 */ } finally { demPruning = false; }
  }

  /// 1つの層から1点。タイル自体が取れなければ undefined、「標高なし」画素なら null
  async function sampleLayer(layer, lat, lon, z) {
    const fx = tileXf(lon, z), fy = tileYf(lat, z);
    const img = await loadTile(z, Math.floor(fx), Math.floor(fy), layer);
    if (!img) return undefined;
    const px = Math.min(img.width - 1, Math.floor((fx % 1) * img.width));
    const py = Math.min(img.height - 1, Math.floor((fy % 1) * img.height));
    const i = (py * img.width + px) * 4;
    return pixelToElevation(img.data[i], img.data[i + 1], img.data[i + 2]);
  }

  /*
   * 標高タイルは、画素ごとに最も精度の高いDEMから読む（2026-10-05 ユーザー「標高は全て一番精度が高いやつを使うようにしてよ」）。
   * 1mメッシュ（航空レーザ。dem1a_png、z17まで）→ 5m（航空レーザ。dem5a_png、z15まで）→ 5m（写真測量。dem5b・dem5c、z15まで）→ 10m（dem_png、z14まで）。
   * 1m・5mにも縮小版（z8〜）があり、同じズームなら画素の大きさは同じで、元のDEMの精度だけが上がる。
   * 上の層はタイルがあっても範囲外の画素が「標高なし」なので画素ごとに下へ落とす。1mも5m（レーザ）も無ければ10mを見て、
   * 10mでも「標高なし」かタイルが無ければ海（写真測量の5mを取りに行かない。海の上で404を並べないため）。
   * 2026-10-05 まで10mだけ（dem_png）。1mは関東の平野・山地、富士山、屋久島まで実測で返った（大雪山は5mだけ）。
   * 10mだけのときとの違い（月の全周の地平線・40km）: 高尾山の中腹で中央0.65°・最大11°、河口湖北岸で最大0.9°、鷺沼北公園で最大0.3°。
   * 鷺沼北公園から見た富士山の稜線は最大0.8′。代わりに初回の取得が増える（月の全周の地平線で 1.7MB→6.7MB、高尾山の中腹で 2.4MB→9.0MB。30日とっておく）。
   * 10mを先に見て海を確かめる順（1m→10m→5m）より、1地点あたり0.2〜1.4MB少ない（2026-10-05 実測）
   */
  /// 標高タイルから1点（最も精度の高い層）。タイル自体が取れなければ undefined、海なら null
  async function sampleTile(lat, lon, z) {
    if (!inJapan(lat, lon)) return undefined;
    for (const [layer, maxZ] of [["dem1a_png", 17], ["dem5a_png", 15]]) {
      const v = await sampleLayer(layer, lat, lon, Math.min(z, maxZ));
      if (Number.isFinite(v)) return v;
    }
    const ten = await sampleLayer("dem_png", lat, lon, Math.min(z, 14));
    if (!Number.isFinite(ten)) return ten;
    for (const [layer, maxZ] of [["dem5b_png", 15], ["dem5c_png", 15]]) {
      const v = await sampleLayer(layer, lat, lon, Math.min(z, maxZ));
      if (Number.isFinite(v)) return v;
    }
    return ten;
  }

  /*
   * 観測点からの距離に合わせたズーム。観測点から見て画素1つが0.5°以下になるまで上げる（z17＝約1mまで）。
   * 見上げ角の誤差は「画素の中の高さの違い ÷ 距離」なので、近い点ほど細かい画素が要る。100m先はz17、1km先はz14、3km先はz13。
   * 以前は一律z11（1画素 約60m）で、100m先の点は画素1つが30°に見えていた。
   * 0.5°は急な斜面（傾き0.5）でも見上げ角の誤差が0.2°以内で、地平線を測る距離の刻みより細かい。0.3°にすると月の全周の地平線で
   * 1mのタイルが56枚→82枚（従来の10mは22枚）に増えるので、ここで止めた（2026-10-05 鷺沼北公園で実測）。
   * 遠い点は呼び手のズーム（base）より粗くしない。輪1本あたりのタイルは数枚で済む（画素が距離に比例して大きくなるため）。
   */
  const NEAR_PIXEL_RAD = 0.5 * DEG;
  function zoomFor(from, p, base) {
    if (!from) return base;
    const dy = (p.latitude - from.latitude) * 111195;
    const dx = (p.longitude - from.longitude) * 111195 * Math.cos(from.latitude * DEG);
    const want = Math.max(0.01, Math.hypot(dx, dy) * NEAR_PIXEL_RAD);
    const z = Math.ceil(Math.log2(156543.03 * Math.cos(p.latitude * DEG) / want));
    return Math.max(base, Math.min(17, z));
  }

  /// 標高タイルから1点。取れなければ null（呼び手が Open-Meteo へ落とす）
  async function elevationFromTile(lat, lon, z = 11) {
    const v = await sampleTile(lat, lon, z);
    return v === undefined ? null : v;
  }

  /// 標高タイルだけで多数の点を読む。海・国外・読めない点は海面（0m）。Open-Meteo へ落とさない（遠くの海まで引くと 429 になる）
  async function tileElevations(points, z) {
    return Promise.all(points.map((p) => elevationFromTile(p.latitude, p.longitude, z).then((v) => v ?? 0, () => 0)));
  }

