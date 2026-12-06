  // ---------------------------------------------------------------- 水の上か（2026-10-01）
  //
  // **観測地点を水の上に置かない**（ユーザー「観測地点は陸上に」「他の観測地点も水の上にならないように」）。
  // ISS の中心線のいちばん近い点が海の上に出ていて、川岸の候補地は川の中心線の上に立たせていた。
  //
  // **標高タイルでは見分けられない。** 海は「標高なし」になるが、湖・池・川の水面には標高が入っている
  // （霞ヶ浦 0.2m・琵琶湖 84.6m・荒川 −0.6m。5m メッシュでも井の頭池や川に値がある。2026-10-01 実測）。
  // 国土地理院の最適化ベクトルタイルの「水域」（WA 層）を使う。海・湖・池・川の水面が面で入っている
  // （同日実測: 東京湾・琵琶湖・霞ヶ浦・河口湖・不忍池・井の頭池が水、川岸候補の中心線の点は14中12が水。
  // 残り2つは河川敷の乾いた所）。z16 で1枚 約600m 四方・20KB 前後。
  // **タイルの無い升目（404）は外洋**（陸のある升目には必ず道や建物が入る）。
  const WATER_TILE = "https://cyberjapandata.gsi.go.jp/xyz/optimal_bvmap-v1";
  const WATER_Z = 16;
  const waterTiles = new Map();

  /// MVT（Mapbox Vector Tile）から「水域」の面だけを読む。依存を持たないので、要るところだけ手で解く。
  /// `codeKey` を渡すと、面ごとのその属性（数）も `codes` に返す（建物の種別 vt_code。2026-10-06）
  function decodeWaterLayer(u8, layerName = "WA", codeKey = null) {
    let p = 0;
    const varint = () => { let r = 0, s = 0, b; do { b = u8[p++]; r += (b & 0x7f) * 2 ** s; s += 7; } while (b & 0x80); return r; };
    const skip = (w) => { if (w === 0) varint(); else if (w === 1) p += 8; else if (w === 2) { const l = varint(); p += l; } else if (w === 5) p += 4; };
    const zz = (n) => (n >>> 1) ^ -(n & 1);
    while (p < u8.length) {
      const tag = varint();
      if ((tag >> 3) !== 3 || (tag & 7) !== 2) { skip(tag & 7); continue; }
      const layerEnd = varint() + p;
      let name = "", extent = 4096;
      const polys = [], tagsOf = [], keys = [], values = [];
      while (p < layerEnd) {
        const t = varint(), f = t >> 3, w = t & 7;
        if (f === 1 && w === 2) { const l = varint(); name = new TextDecoder().decode(u8.subarray(p, p + l)); p += l; }
        else if (f === 5 && w === 0) extent = varint();
        else if (codeKey && f === 3 && w === 2) { const l = varint(); keys.push(new TextDecoder().decode(u8.subarray(p, p + l))); p += l; }
        else if (codeKey && f === 4 && w === 2) {
          // 値は整数（uint/sint/int）だけ読む。種別コードは整数
          const end = varint() + p;
          let v = null;
          while (p < end) { const vt = varint(), vf = vt >> 3; if (vf === 4 || vf === 5) v = varint(); else if (vf === 6) v = zz(varint()); else skip(vt & 7); }
          values.push(v);
        }
        else if (f === 2 && w === 2) {
          const featEnd = varint() + p;
          let type = 0;
          const geom = [], tags = [];
          while (p < featEnd) {
            const ft = varint(), ff = ft >> 3, fw = ft & 7;
            if (ff === 3 && fw === 0) type = varint();
            else if (ff === 4 && fw === 2) { const end = varint() + p; while (p < end) geom.push(varint()); }
            else if (codeKey && ff === 2 && fw === 2) { const end = varint() + p; while (p < end) tags.push(varint()); }
            else skip(fw);
          }
          if (type !== 3) continue;          // 面だけ
          const rings = [];
          let x = 0, y = 0, cur = null;
          for (let i = 0; i < geom.length;) {
            const c = geom[i++], id = c & 7, n = c >> 3;
            if (id === 7) { if (cur) rings.push(cur); cur = null; continue; }
            for (let k = 0; k < n; k++) {
              x += zz(geom[i++]); y += zz(geom[i++]);
              if (id === 1) { if (cur) rings.push(cur); cur = [[x, y]]; } else if (cur) cur.push([x, y]);
            }
          }
          if (cur) rings.push(cur);
          polys.push(rings);
          tagsOf.push(tags);
        } else skip(w);
      }
      p = layerEnd;
      if (name === layerName) {
        if (!codeKey) return { extent, polys };
        // 層の中で keys・values は地物より後に来ることがあるので、層を読み終えてから引く
        const ki = keys.indexOf(codeKey);
        const codes = tagsOf.map((tags) => { for (let i = 0; i < tags.length; i += 2) if (tags[i] === ki) return values[tags[i + 1]] ?? null; return null; });
        return { extent, polys, codes };
      }
    }
    return { extent: 4096, polys: [], codes: [] };   // その層の無い升目
  }

  /// 面の中か（穴は外側の輪と逆回りなので、輪をまとめて偶奇で数えれば穴も効く）
  function inWaterLayer(layer, px, py) {
    for (const rings of layer.polys) {
      let inside = false;
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [xi, yi] = ring[i], [xj, yj] = ring[j];
          if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
        }
      }
      if (inside) return true;
    }
    return false;
  }

  function loadWaterTile(x, y, fetchImpl) {
    const key = `${x}/${y}`;
    if (waterTiles.has(key)) return waterTiles.get(key);
    const p = (async () => {
      try {
        const res = await fetchImpl(`${WATER_TILE}/${WATER_Z}/${x}/${y}.pbf`);
        if (res.status === 404) return "sea";
        if (!res.ok) return null;
        return decodeWaterLayer(new Uint8Array(await res.arrayBuffer()));
      } catch { return null; }
    })();
    waterTiles.set(key, p);
    // 取れなかった升目は憶えない（次に呼ばれたときに取り直す）
    p.then((v) => { if (v === null) waterTiles.delete(key); });
    return p;
  }

