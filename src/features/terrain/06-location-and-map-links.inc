  // ---------------------------------------------------------------- 建物（urban 層）

  // Overpass は**よく 504 を返す**（混んでいる時間帯は連発する。2026-09-14 実測）。
  // 1本だけに頼ると市街地で建物層が入らない日ができるので、順に試す。
  // 受付（overpass-api.de）が止まる・混むときは、裏の個別サーバー（z・lz4）が応答することが多い
  // （2026-09-30。受付が混んで 504 のあいだも z・lz4 は2秒で返した）。順に試す
  const OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    // overpass-api.de の3台が接続を断り（この回線の遮断の疑い）、kumi も返らないときに通った（2026-10-02 実測）
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  ];

  // 月の仕様「地平線」: 行き先の代表点を、建物脇の観測点と取り違えない。
  // 新規検索は Nominatim の種別を保存。旧検索だけ自治体名の末尾で移行する。
  function locationScope(place = {}) {
    if (place.locationScope === "area" || place.locationScope === "point") return place.locationScope;
    if (place.id === "default") return "area";
    if (String(place.id || "").startsWith("search:") && /[市区町村]$/.test(place.name || "")) return "area";
    return "point";
  }

  function searchLocationScope(result) {
    const category = result.category || result.class;
    const type = result.addresstype || result.type;
    return category === "boundary" || (category === "place" &&
      ["country", "state", "province", "region", "county", "municipality", "city", "town", "village",
       "hamlet", "borough", "city_district", "suburb", "quarter", "neighbourhood", "island"].includes(type))
      ? "area" : "point";
  }

  /**
   * 緯度経度らしき文字列を読む。地図アプリからの貼り付けをそのまま受ける。
   *   「35.31176, 139.47653」「35.31176 139.47653」
   *   「35°18'42.3"N 139°28'35.5"E」（Googleマップの表記）
   *   「N35.31176 E139.47653」
   * 読めなければ null。**日本の外でも読む**（判断は呼び手に任せる）。
   */
  /**
   * 地図アプリのURLから緯度経度を取り出す。**通信しない**ので、
   * 短縮リンク（maps.app.goo.gl/…）は読めない（座標が本文に無く、転送先を読むには通信が要る）。
   *   Googleマップ  /maps/@35.36,138.72,17z ／ ?q=35.36,138.72 ／ ?ll= ／ !3d35.36!4d138.72
   *   Appleマップ   ?ll=35.36,138.72 ／ ?coordinate=
   *   地理院地図    #15/35.360/138.727
   *   OpenStreetMap #map=15/35.360/138.727
   */
  function parseMapLink(text) {
    const t = String(text || "").trim();
    if (!/^https?:\/\//i.test(t)) return null;
    const num = "(-?\\d{1,3}(?:\\.\\d+)?)";
    const patterns = [
      new RegExp(`[?&](?:q|ll|sll|coordinate|daddr|center)=${num}%2C${num}`, "i"),
      new RegExp(`[?&](?:q|ll|sll|coordinate|daddr|center)=${num},\\s*${num}`, "i"),
      new RegExp(`/@${num},${num}`),                       // Googleマップの表示位置
      new RegExp(`!3d${num}!4d${num}`),                    // Googleマップの地物の位置
      new RegExp(`[#&]map=\\d+(?:\\.\\d+)?/${num}/${num}`),   // OpenStreetMap
      new RegExp(`#\\d+(?:\\.\\d+)?/${num}/${num}`),          // 地理院地図
      new RegExp(`[?&]lat=${num}[&#].*?[?&]lon(?:gitude)?=${num}`, "i"),
    ];
    for (const re of patterns) {
      const m = t.match(re);
      if (!m) continue;
      const lat = Number(m[1]), lon = Number(m[2]);
      if (Number.isFinite(lat) && Number.isFinite(lon)
          && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { latitude: lat, longitude: lon };
    }
    return null;
  }

  /// 短縮リンクかどうか。**中身は読めない**（座標が本文に無く、転送先を読むには通信が要る）。
  /// 画面で「一度開いて貼り直して」と案内するために見分ける。
  const isShortMapLink = (text) =>
    /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs|maps\.apple\.com\/p\/)/i.test(String(text || "").trim());

  function parseLatLon(text) {
    const link = parseMapLink(text);
    if (link) return link;
    const t = String(text || "").trim()
      // コピーした座標対の丸括弧だけを外す。途中の地名や不揃いな括弧は受理しない。
      .replace(/^(?:\(\s*([^()]*)\s*\)|（\s*([^（）]*)\s*）)$/, (_all, half, full) => (half ?? full).trim())
      .replace(/[，、]/g, ",")                     // 全角の区切り
      .replace(/[０-９．－]/g, (c) => "0123456789.-"["０１２３４５６７８９．－".indexOf(c)])
      // **分・秒・度の記号をそろえる。** iPhone は打った ' と " を自動で丸い引用符（’ ”）に変えるので、
      // そのままでは読めず、地名として検索して何も出なかった（2026-10-01 ユーザー「35°44'52.1"N 139°55'49.1"E が検索できない」）。
      // 記号は字の見た目が似ていて、書き写すとまとめて直線の引用符になってしまうので、\u で書く
      .replace(/[\u2018\u2019\u02BC\u2032\uFF07\u00B4\u0060]/g, "'")   // ‘ ’ ʼ ′ ＇ ´ `
      .replace(/[\u201C\u201D\u02BA\u2033\uFF02]/g, '"')               // “ ” ʺ ″ ＂
      .replace(/[\u00BA\u02DA]/g, "\u00B0");                              // º ˚ → °
    if (!t) return null;
    // 度分秒。N/S/E/W は前後どちらでもよい
    const dms = /([NSEWnsew])?\s*(\d{1,3})[\u00B0度]\s*(?:(\d{1,2})['分]\s*(?:([\d.]+)["秒]?)?)?\s*([NSEWnsew])?/g;
    const found = [];
    let m;
    while ((m = dms.exec(t)) !== null) {
      if (!m[2]) continue;
      const sign = /[SWsw]/.test(`${m[1] || ""}${m[5] || ""}`) ? -1 : 1;
      const value = sign * (Number(m[2]) + Number(m[3] || 0) / 60 + Number(m[4] || 0) / 3600);
      found.push({ value, hemi: (m[1] || m[5] || "").toUpperCase() });
      if (found.length === 2) break;
    }
    if (found.length === 2) {
      const [a, b] = found;
      const latFirst = !(a.hemi === "E" || a.hemi === "W" || b.hemi === "N" || b.hemi === "S");
      const lat = latFirst ? a.value : b.value, lon = latFirst ? b.value : a.value;
      if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { latitude: lat, longitude: lon };
      return null;
    }
    // 十進。「N35.3, E139.4」も読む
    const dec = t.match(/^([NSns])?\s*(-?\d{1,3}(?:\.\d+)?)\s*[NSns]?\s*[,\s]\s*([EWew])?\s*(-?\d{1,3}(?:\.\d+)?)\s*[EWew]?$/);
    if (!dec) return null;
    let lat = Number(dec[2]), lon = Number(dec[4]);
    if (/[Ss]/.test(dec[1] || "")) lat = -Math.abs(lat);
    if (/[Ww]/.test(dec[3] || "")) lon = -Math.abs(lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { latitude: lat, longitude: lon };
  }

