  /// 国土地理院の地名検索の結果が「地域の代表点」かどうか。
  /// 行政区画の名前（◯◯都・◯◯市・◯◯区…）だけのときは代表点、
  /// 施設や地物の名前なら点として扱う。**代表点ではダイヤモンド富士も建物の地平線も出せない。**
  /**
   * 展望台の高さ。**塔の先端の高さと、展望台の床の高さは違う。**
   *
   * OSM の `height` は構造物の高さなので、東京タワーなら 333m（先端）で、
   * 図面から推定するメインデッキ床125mとは別物。地平線も月の出も、立つ高さで変わる。
   * **公表値のあるものは名前で持つ。**
   *
   * `aglM` は地上からの高さ。地面の標高は標高タイルから足す。
   * 出典は各施設の公表値（2026-09-28 時点）。
   * **案内の「150m」「250m」が海抜のことがある。** 六本木ヒルズ（32m）・サンシャイン60（30m）は
   * 海抜で案内しているので、地上へ直して持つ（2026-10-02。それまで海抜の数字を地上として足し、20〜30m 高く解いていた）。
   */
  // 東京タワーは設計・計測資料の床高を推定使用。公称150/250と物理床高を分離。
  // tools/全モデルの精度監査.md参照。現在の床の実測値ではない。
  const OBSERVATION_DECKS = [
    // 区公式: 本庁舎20階・地上80m。公称の眺望高さで、床高の実測ではない。
    { match: /練馬区役所本庁舎|練馬区役所/, place: {
      name: "練馬区役所", aliases: ["練馬区役所本庁舎", "練馬区役所 展望ロビー", "練馬区役所20階展望ロビー"],
      latitude: 35.7355833333, longitude: 139.6516666667,
      detail: "東京都練馬区豊玉北6丁目12番1号 ・ 本庁舎20階展望ロビー", kind: "施設"
    }, decks: [{ name: "展望ロビー（20階・高さは公称）", aglM: 80,
      source: "https://www.city.nerima.tokyo.jp/shisetsu/ku/ku/tenbo.html", heightBasis: "published-viewpoint" }] },
    { match: /東京スカイツリー|スカイツリー/, decks: [
      { name: "天望デッキ", aglM: 350 }, { name: "天望回廊", aglM: 450 }] },
    { match: /東京タワー/, decks: [
      { name: "メインデッキ（床高は推定）", aglM: 125 }, { name: "トップデッキ（床高は推定）", aglM: 223.55 }] },
    { match: /あべのハルカス/, decks: [{ name: "ハルカス300", aglM: 300 }] },
    { match: /六本木ヒルズ|森タワー|東京シティビュー/, decks: [
      { name: "東京シティビュー", aglM: 218 }, { name: "スカイデッキ", aglM: 238 }] },
    { match: /渋谷スカイ|渋谷スクランブルスクエア/, decks: [{ name: "展望台", aglM: 229, heightBasis: "published-viewpoint", source: "https://www.shibuya-scramble-square.com/sky/" }] },
    { match: /サンシャイン ?60/, decks: [{ name: "展望台", aglM: 221 }] },
    { match: /東京都庁/, decks: [{ name: "展望室", aglM: 202, heightBasis: "published-viewpoint", source: "https://www.zaimu.metro.tokyo.lg.jp/tochousha/goannai/tenbou/" }] },
    { match: /横浜ランドマークタワー|スカイガーデン/, decks: [{ name: "スカイガーデン", aglM: 273 }] },
    { match: /江の?島シーキャンドル/, decks: [{ name: "展望台", aglM: 42 }] },
    { match: /千葉ポートタワー/, decks: [{ name: "展望台", aglM: 113 }] },
    { match: /東京ワールドゲート|虎ノ門ヒルズ/, decks: [{ name: "展望台", aglM: 250 }] },
  ];
  // **施設名を含むだけの別物**を弾く。「東京タワー前交番」は展望台ではない
  const NOT_THE_PLACE = /(交番|派出所|駐在所|駅|バス停|停留所|郵便局|入口|出口|前|通り|商店|ストア|学校|病院|タウン|ホテル)/;
  // 「東京都庁舎」のように、少しだけ長い言い方は同じ施設として通す
  const SAME_PLACE_TAIL = /^[\s　]*(?:[0-9]+階)?(展望|天望|メイン|トップ|デッキ|回廊|スカイ|ガーデン|タワー|ビル|棟|本社)/;

  /**
   * 名前から展望台の高さを引く。無ければ null。
   * **名前の頭から当たることを求める。** 部分一致だけだと
   * 「愛宕警察署東京タワー前交番」が展望台になる（2026-09-28 実測）。
   */
  function decksFor(name) {
    if (!name) return null;
    const n = String(name).trim();
    for (const d of OBSERVATION_DECKS) {
      const m = d.match.exec(n);
      if (!m || m.index !== 0) continue;
      const rest = n.slice(m[0].length);
      if (NOT_THE_PLACE.test(rest)) continue;
      if (rest === "" || rest.length <= 1 || SAME_PLACE_TAIL.test(rest)) return d.decks;
    }
    return null;
  }

  /**
   * 展望台の呼び名。**地点の名前と同じなら「展望台」と書く。**
   * 「渋谷スカイ」で「渋谷スカイ 地上229m」と出ると、名前が二度出て読みにくい
   * （2026-09-28 ユーザー指摘）。固有の呼び名があるものだけ、その名前で出す。
   */
  function deckLabel(deckName, placeName) {
    const d = String(deckName || "").trim(), p = String(placeName || "").trim();
    if (!d) return "展望台";
    if (!p) return d;
    return (p.includes(d) || d.includes(p)) ? "展望台" : d;
  }

  /**
   * OSM のタグから構造物の高さを読む。**展望台の高さではない。**
   * `height` があればそれ、無ければ階数から（1階3.3m）。
   * @returns {{m:number, from:string}|null}
   */
  function structureHeight(tags) {
    if (!tags) return null;
    const h = parseFloat(tags.height);
    if (Number.isFinite(h) && h > 3 && h < 1000) return { m: h, from: "height" };
    const lv = parseFloat(tags["building:levels"]);
    if (Number.isFinite(lv) && lv >= 2 && lv < 200) return { m: Math.round(lv * 3.3), from: "levels" };
    return null;
  }

  /// 展望台・塔・高い建物か（検索結果に印を付けるため）
  function isLookout(r) {
    const t = (r && r.extratags) || {};
    if (r && (r.type === "viewpoint" || t.tourism === "viewpoint")) return "viewpoint";
    if (t["tower:type"] === "observation") return "observation";
    if ((r && r.type === "tower") || t.man_made === "tower") return "tower";
    const h = structureHeight(t);
    if (h && h.m >= 30) return "building";
    return null;
  }

  function gsiLocationScope(title) {
    const t = String(title || "").trim();
    if (!t) return "area";
    // 「東京都練馬区」「静岡県富士宮市」のように行政区画だけで終わるもの
    return /^[^\s]*?(都|道|府|県)?[^\s]*?(市|区|町|村|郡)$/.test(t) || /^[^\s]+(都|道|府|県)$/.test(t)
      ? "area" : "point";
  }

  // 建物は数mの移動で変わる。地面と目の高さも別々にキーへ含める。
  function urbanCacheKey(observer) {
    return JSON.stringify([observer.latitude, observer.longitude, observer.groundM, observer.elevation]);
  }

  /// 輪郭（緯度経度の多角形）が点を含むか。建物の大きさなら平面近似で足りる
  function containsPoint(geometry, lat, lon) {
    let inside = false;
    for (let i = 0, j = geometry.length - 1; i < geometry.length; j = i++) {
      const a = geometry[i], b = geometry[j];
      if ((a.lat > lat) !== (b.lat > lat)
          && lon < (b.lon - a.lon) * (lat - a.lat) / (b.lat - a.lat) + a.lon) inside = !inside;
    }
    return inside;
  }

  /**
   * Wikidata にある高さ（P2048、地上から）と標高（P2044）。メートル（Q11573）とフィート（Q3710）だけ読む。
   * OpenStreetMap に高さが無い目標物でも、wikidata の参照があれば取れる（大平和祈念塔は OSM に高さが無く、Wikidata に 180m。2026-10-01
   * ユーザー「検索したらその建物、目標物の高さを取得して出すとかだとダメなの？」）。読めなければ null
   */
  async function wikidataHeight(qid, { fetchImpl = null, timeoutMs = 8000 } = {}) {
    if (!/^Q\d+$/.test(String(qid || ""))) return null;
    const f = fetchImpl || (typeof fetch === "function" ? fetch : null);
    if (!f) return null;
    try {
      const res = await f(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims&format=json&origin=*`, {
        signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined });
      if (!res.ok) return null;
      const d = await res.json();
      const claims = (d && d.entities && d.entities[qid] && d.entities[qid].claims) || {};
      const RANK = { preferred: 0, normal: 1, deprecated: 9 };
      const pick = (pid) => {
        const list = (claims[pid] || []).slice().sort((a, b) => (RANK[a.rank] ?? 5) - (RANK[b.rank] ?? 5));
        for (const c of list) {
          const v = c.rank !== "deprecated" && c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value;
          if (!v) continue;
          const amt = parseFloat(v.amount), unit = String(v.unit || "").split("/").pop();
          const m = unit === "Q11573" ? amt : unit === "Q3710" ? amt * 0.3048 : NaN;
          if (Number.isFinite(m) && m > 0) return m;
        }
        return null;
      };
      const out = { heightM: pick("P2048"), elevationM: pick("P2044") };
      return out.heightM || out.elevationM ? out : null;
    } catch { return null; }
  }

