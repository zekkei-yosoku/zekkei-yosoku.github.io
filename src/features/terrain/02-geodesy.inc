  /*
   * 方位・距離・行き先は**楕円体（WGS84）の測地線**で解く（Vincenty）。2026-10-05 まで地球を球として解いていて、
   * 日本の緯度では北東・南東・南西・北西の向きで方位が最大0.12〜0.14°ずれた（南北・東西では0）。
   * 鷺沼北公園→スカイツリーで 57.2954° と出て、正しくは 57.4108°（国土地理院の測量計算と一致）。
   * 0.115° は月の直径の2割で、月が塔を横切る高さが約7′下に予測されていた（ユーザーの連写で発覚）。
   * 天体の方位は地理緯度の北から測るので、地上の目標もこの方位で比べる。
   */
  const WGS_A = 6378137, WGS_F = 1 / 298.257223563, WGS_B = WGS_A * (1 - WGS_F);
  /// 測地線の逆問題。{ km, azimuth（出発点での方位） }。収束しなければ球で返す（対蹠点の近くだけ）
  function inverse(aLat, aLon, bLat, bLon) {
    if (aLat === bLat && aLon === bLon) return { km: 0, azimuth: 0 };
    const L = (bLon - aLon) * DEG;
    const U1 = Math.atan((1 - WGS_F) * Math.tan(aLat * DEG)), U2 = Math.atan((1 - WGS_F) * Math.tan(bLat * DEG));
    const sU1 = Math.sin(U1), cU1 = Math.cos(U1), sU2 = Math.sin(U2), cU2 = Math.cos(U2);
    let lam = L, sinS, cosS, sig, cos2a, cos2sm, sinL, cosL;
    for (let i = 0; i < 100; i++) {
      sinL = Math.sin(lam); cosL = Math.cos(lam);
      sinS = Math.hypot(cU2 * sinL, cU1 * sU2 - sU1 * cU2 * cosL);
      if (sinS === 0) return { km: 0, azimuth: 0 };
      cosS = sU1 * sU2 + cU1 * cU2 * cosL; sig = Math.atan2(sinS, cosS);
      const sinA = cU1 * cU2 * sinL / sinS; cos2a = 1 - sinA * sinA;
      cos2sm = cos2a ? cosS - 2 * sU1 * sU2 / cos2a : 0;
      const C = WGS_F / 16 * cos2a * (4 + WGS_F * (4 - 3 * cos2a)), prev = lam;
      lam = L + (1 - C) * WGS_F * sinA * (sig + C * sinS * (cos2sm + C * cosS * (-1 + 2 * cos2sm * cos2sm)));
      if (Math.abs(lam - prev) < 1e-12) {
        const u2 = cos2a * (WGS_A * WGS_A - WGS_B * WGS_B) / (WGS_B * WGS_B);
        const A_ = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2))), B_ = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
        const dS = B_ * sinS * (cos2sm + B_ / 4 * (cosS * (-1 + 2 * cos2sm * cos2sm) - B_ / 6 * cos2sm * (-3 + 4 * sinS * sinS) * (-3 + 4 * cos2sm * cos2sm)));
        const az = Math.atan2(cU2 * sinL, cU1 * sU2 - sU1 * cU2 * cosL) / DEG;
        return { km: WGS_B * A_ * (sig - dS) / 1000, azimuth: (az % 360 + 360) % 360 };
      }
    }
    return { km: sphereKm(aLat, aLon, bLat, bLon), azimuth: sphereBearing(aLat, aLon, bLat, bLon) };
  }

  // Rejection bounds for a fixed group of ridge vertices. Selected leaves
  // still run the unchanged inverse above. Regions own no cross-solve cache.
  const prepareInverseRegion = (() => {
    const data = new WeakMap(), keys = ['latitude', 'longitude', 'sU', 'cU', 'sPhi', 'cPhi'];
    const Cmax = WGS_F * (4 + 4 * WGS_F) / 16 * (1 + 1e-10), B = 3 * Cmax + 19 * Cmax * Cmax;
    const q = WGS_F * 1.01, kappa = q / (1 - q), lambdaSlack = 1e-10;
    // Outward arithmetic slack and explicit elementary-function slack. The
    // poorly conditioned short/polar/equatorial/antipodal cases fall back.
    const pad = x => 4e-15 * Math.max(1, Math.abs(x)), interval = (a, b = a) => [a - pad(a), b + pad(b)];
    const add = (a, b) => interval(a[0] + b[0], a[1] + b[1]), sub = (a, b) => interval(a[0] - b[1], a[1] - b[0]);
    const mul = (a, b) => { const x = [a[0] * b[0], a[0] * b[1], a[1] * b[0], a[1] * b[1]]; return interval(Math.min(...x), Math.max(...x)); };
    const scale = (a, k) => mul(a, [k, k]);
    function trig(a, cosine = false) {
      if (a[1] - a[0] >= 2 * Math.PI) return [-1 - 1e-14, 1 + 1e-14];
      const fn = cosine ? Math.cos : Math.sin, values = [fn(a[0]), fn(a[1])], offset = cosine ? 0 : Math.PI / 2;
      for (let n = Math.ceil((a[0] - offset) / Math.PI); offset + n * Math.PI <= a[1]; n++) values.push(n % 2 === 0 ? 1 : -1);
      return [Math.min(...values) - 1e-14, Math.max(...values) + 1e-14];
    }
    function hypotenuse(x, y) {
      const min = a => a[0] <= 0 && a[1] >= 0 ? 0 : Math.min(Math.abs(a[0]), Math.abs(a[1]));
      const max = a => Math.max(Math.abs(a[0]), Math.abs(a[1]));
      return interval(Math.hypot(min(x), min(y)) - 1e-14, Math.hypot(max(x), max(y)) + 1e-14);
    }
    function direction(x, y) {
      if (x[0] <= 0 && x[1] >= 0 && y[0] <= 0 && y[1] >= 0) return null;
      const angles = []; for (const a of x) for (const b of y) angles.push((Math.atan2(b, a) / DEG + 360) % 360);
      angles.sort((a, b) => a - b); let gap = -1, start = 0, end = 0;
      for (let i = 0; i < angles.length; i++) {
        const j = (i + 1) % angles.length, d = angles[j] + (j ? 0 : 360) - angles[i];
        if (d > gap) { gap = d; start = angles[j]; end = angles[i] + (j ? 360 : 0); }
      }
      return { azimuth: ((start + end) / 2) % 360, marginDeg: (end - start) / 2 + 1e-7 };
    }
    function ratio(s, upper) {
      if (s < 1e-6) return upper ? 1 + s * s + 1e-14 : 1 - 1e-14;
      return s / (Math.sin(s) + (upper ? -1e-14 : 1e-14)) + (upper ? 1e-14 : -1e-14);
    }
    const methods = Object.freeze({
      bearingIntervalsTo(other) {
        const o = data.get(this), n = data.get(other);
        if (!o || !n || o.latitude[0] !== o.latitude[1] || o.longitude[0] !== o.longitude[1] ||
            Math.abs(o.latitude[0]) < 1 || Math.abs(o.latitude[0]) > 85 || n.latitude[0] < -85 || n.latitude[1] > 85) return null;
        const sU = o.sU[0], cU = o.cU[0], L = scale(sub(n.longitude, o.longitude), DEG), sinL = trig(L), cosL = trig(L, true);
        const y0 = mul(n.cU, sinL), x0 = sub(scale(n.sU, cU), scale(mul(n.cU, cosL), sU));
        const s0 = hypotenuse(x0, y0), c0 = add(scale(n.sU, sU), scale(mul(n.cU, cosL), cU));
        if (!(c0[0] > 0 && s0[0] > 0)) return null;
        const sigma0 = interval(Math.atan2(s0[0], c0[1]) - 1e-14, Math.atan2(s0[1], c0[0]) + 1e-14);
        if (!(sigma0[0] >= 1e-4 && sigma0[1] <= Math.PI / 2 - 1e-4)) return null;
        // All finite lambda iterates lie within L +/- kappa*sigma0. At a
        // converged return the *previous* lambda used for the output also
        // satisfies |F(lambda)-lambda|<1e-12. Intersect its necessary image;
        // lambdaSlack includes that residual and outward finite arithmetic.
        const delta = kappa * sigma0[1] + lambdaSlack;
        let I = add(L, [-delta, delta]);
        // The stored sin/cos pairs need not have an exactly unit norm in
        // binary64. Cover sigma/hypot(x,y), not just ideal sigma/sin(sigma).
        const rlo = ratio(Math.max(0, sigma0[0] - delta), false) * (1 - 1e-10), rhi = ratio(sigma0[1] + delta, true) * (1 + 1e-10);
        // F=L+f*cosU1*cosU2*sin(lambda)*T. With D=cos(2*sigma_m),
        // |C*D|<=3*Cmax and C^2*|-1+2*D^2|<=19*Cmax^2 avoid the
        // ill-conditioned D division and keep all target parameters enclosed.
        const T = interval((1 - Cmax) * rlo - B, rhi + B), coefficient = scale(scale(n.cU, cU), WGS_F);
        for (let i = 0; i < 3; i++) {
          const image = add(add(L, mul(mul(coefficient, trig(I)), T)), [-lambdaSlack, lambdaSlack]);
          I = [Math.max(I[0], image[0]), Math.min(I[1], image[1])]; if (I[0] > I[1]) return null;
        }
        const convergent = direction(sub(scale(n.sU, cU), scale(mul(n.cU, trig(I, true)), sU)), mul(n.cU, trig(I)));
        // The old 100-iteration fallback is a distinct arc; never fill the
        // gap between it and the convergent azimuth with one broad margin.
        const fallback = direction(sub(scale(n.sPhi, o.cPhi[0]), scale(mul(n.cPhi, cosL), o.sPhi[0])), mul(sinL, n.cPhi));
        return convergent && fallback ? [convergent, fallback] : null;
      },
    });
    return function prepareInverseRegion(items) {
      if (this?.inverse !== inverse || !Array.isArray(items) || !items.length) return null;
      const merged = Object.fromEntries(keys.map(key => [key, [Infinity, -Infinity]]));
      for (const item of items) {
        let p = data.get(item);
        if (!p) {
          const latitude = item?.latitude, longitude = item?.longitude;
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
          const phi = latitude * DEG, U = Math.atan((1 - WGS_F) * Math.tan(phi));
          const terms = { latitude, longitude, sU: Math.sin(U), cU: Math.cos(U), sPhi: Math.sin(phi), cPhi: Math.cos(phi) };
          if (Math.abs(Math.hypot(terms.sU, terms.cU) - 1) > 1e-12) return null;
          p = Object.fromEntries(keys.map(key => [key, [terms[key], terms[key]]]));
        }
        for (const key of keys) { merged[key][0] = Math.min(merged[key][0], p[key][0]); merged[key][1] = Math.max(merged[key][1], p[key][1]); }
      }
      const region = Object.freeze(Object.create(methods)); data.set(region, merged); return region;
    };
  })();
  /// 測地線の順問題（方位と距離から行き先）
  // A sight line asks for hundreds of points on one bearing; what depends only on its start is kept for the next call.
  let bearingLine = null;
  function lineFrom(lat, bearingDeg) {
    if (bearingLine && Object.is(bearingLine.lat, lat) && Object.is(bearingLine.bearingDeg, bearingDeg)) return bearingLine;
    const a1 = bearingDeg * DEG, sa1 = Math.sin(a1), ca1 = Math.cos(a1);
    const tU1 = (1 - WGS_F) * Math.tan(lat * DEG), cU1 = 1 / Math.sqrt(1 + tU1 * tU1), sU1 = tU1 * cU1;
    const sig1 = Math.atan2(tU1, ca1), sinA = cU1 * sa1, cos2a = 1 - sinA * sinA;
    const u2 = cos2a * (WGS_A * WGS_A - WGS_B * WGS_B) / (WGS_B * WGS_B);
    const A_ = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2))), B_ = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
    return bearingLine = { lat, bearingDeg, sa1, ca1, cU1, sU1, sig1, sinA, cos2a, A_, B_ };
  }
  function destination(lat, lon, bearingDeg, distanceKm) {
    const { sa1, ca1, cU1, sU1, sig1, sinA, cos2a, A_, B_ } = lineFrom(lat, bearingDeg), s = distanceKm * 1000;
    let sig = s / (WGS_B * A_), cos2sm, sinS, cosS;
    for (let i = 0; i < 100; i++) {
      cos2sm = Math.cos(2 * sig1 + sig); sinS = Math.sin(sig); cosS = Math.cos(sig);
      const dS = B_ * sinS * (cos2sm + B_ / 4 * (cosS * (-1 + 2 * cos2sm * cos2sm) - B_ / 6 * cos2sm * (-3 + 4 * sinS * sinS) * (-3 + 4 * cos2sm * cos2sm)));
      const next = s / (WGS_B * A_) + dS;
      if (Math.abs(next - sig) < 1e-12) { sig = next; break; }
      sig = next;
    }
    cos2sm = Math.cos(2 * sig1 + sig); sinS = Math.sin(sig); cosS = Math.cos(sig);
    const x = sU1 * sinS - cU1 * cosS * ca1;
    const p2 = Math.atan2(sU1 * cosS + cU1 * sinS * ca1, (1 - WGS_F) * Math.hypot(sinA, x));
    const lam = Math.atan2(sinS * sa1, cU1 * cosS - sU1 * sinS * ca1);
    const C = WGS_F / 16 * cos2a * (4 + WGS_F * (4 - 3 * cos2a));
    const L = lam - (1 - C) * WGS_F * sinA * (sig + C * sinS * (cos2sm + C * cosS * (-1 + 2 * cos2sm * cos2sm)));
    let lo = (lon + L / DEG) % 360; if (lo > 180) lo -= 360; if (lo < -180) lo += 360;
    return { latitude: p2 / DEG, longitude: lo };
  }

  function prepareRidgeDestination(lat, lon, bearingDeg) {
    const a1 = bearingDeg * DEG, sa1 = Math.sin(a1), ca1 = Math.cos(a1);
    const tU1 = (1 - WGS_F) * Math.tan(lat * DEG), cU1 = 1 / Math.sqrt(1 + tU1 * tU1), sU1 = tU1 * cU1;
    const sig1 = Math.atan2(tU1, ca1), sinA = cU1 * sa1, cos2a = 1 - sinA * sinA;
    const u2 = cos2a * (WGS_A * WGS_A - WGS_B * WGS_B) / (WGS_B * WGS_B);
    const A_ = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2))), B_ = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
    return distanceKm => {
    const s = distanceKm * 1000;
    let sig = s / (WGS_B * A_), cos2sm, sinS, cosS;
    for (let i = 0; i < 100; i++) {
      cos2sm = Math.cos(2 * sig1 + sig); sinS = Math.sin(sig); cosS = Math.cos(sig);
      const dS = B_ * sinS * (cos2sm + B_ / 4 * (cosS * (-1 + 2 * cos2sm * cos2sm) - B_ / 6 * cos2sm * (-3 + 4 * sinS * sinS) * (-3 + 4 * cos2sm * cos2sm)));
      const next = s / (WGS_B * A_) + dS;
      if (Math.abs(next - sig) < 1e-12) { sig = next; break; }
      sig = next;
    }
    cos2sm = Math.cos(2 * sig1 + sig); sinS = Math.sin(sig); cosS = Math.cos(sig);
    const x = sU1 * sinS - cU1 * cosS * ca1;
    const p2 = Math.atan2(sU1 * cosS + cU1 * sinS * ca1, (1 - WGS_F) * Math.hypot(sinA, x));
    const lam = Math.atan2(sinS * sa1, cU1 * cosS - sU1 * sinS * ca1);
    const C = WGS_F / 16 * cos2a * (4 + WGS_F * (4 - 3 * cos2a));
    const L = lam - (1 - C) * WGS_F * sinA * (sig + C * sinS * (cos2sm + C * cosS * (-1 + 2 * cos2sm * cos2sm)));
    let lo = (lon + L / DEG) % 360; if (lo > 180) lo -= 360; if (lo < -180) lo += 360;
    return { latitude: p2 / DEG, longitude: lo };
    };
  }

  function prepareRidgeElevation(distanceKm, observerHeightM, { k = A.REFRACTION_K } = {}) {
    const R = A.EARTH_R_KM * k;
    const ro = R + observerHeightM / 1000;
    const theta = distanceKm / R, cosTheta = Math.cos(theta), sinTheta = Math.sin(theta);
    return targetHeightM => {
      const rt = R + targetHeightM / 1000;
      return Math.atan2(rt * cosTheta - ro, rt * sinTheta) / DEG;
    };
  }

  /// 2点間の方位角（北から東回り、出発点での測地線の向き）
  const bearing = (aLat, aLon, bLat, bLon) => inverse(aLat, aLon, bLat, bLon).azimuth;
  /// 測地線の長さ[km]
  const distanceKm = (aLat, aLon, bLat, bLon) => inverse(aLat, aLon, bLat, bLon).km;

  // 球での値。逆問題が収束しない（対蹠点の近く）ときの受け皿だけに使う
  function sphereBearing(aLat, aLon, bLat, bLon) {
    const p1 = aLat * DEG, p2 = bLat * DEG, dl = (bLon - aLon) * DEG;
    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return ((Math.atan2(y, x) / DEG) % 360 + 360) % 360;
  }
  function sphereKm(aLat, aLon, bLat, bLon) {
    const p1 = aLat * DEG, p2 = bLat * DEG;
    const dp = p2 - p1, dl = (bLon - aLon) * DEG;
    const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /**
   * 標高をまとめて引く。**100点ずつに割って投げる。**
   * @param {Array} points [{latitude, longitude}]
   * @returns {Promise<number[]>} 標高[m]。取れなかった点は null
   */
  async function fetchElevations(points, { fetchImpl = global.fetch, timeoutMs = 20000 } = {}) {
    const out = [];
    for (let i = 0; i < points.length; i += MAX_POINTS) {
      const chunk = points.slice(i, i + MAX_POINTS);
      const q = `latitude=${chunk.map((p) => p.latitude.toFixed(5)).join(",")}`
              + `&longitude=${chunk.map((p) => p.longitude.toFixed(5)).join(",")}`;
      // 429（呼びすぎ）は待って試し直す。**黙って諦めない、無限に叩かない。**
      let res = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        res = await fetchImpl(`${ENDPOINT}?${q}`, { signal: AbortSignal.timeout(timeoutMs) });
        if (res.ok) break;
        if (res.status !== 429 && res.status < 500) break;
        await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
      }
      if (!res || !res.ok) throw new Error(`標高が取れません（HTTP ${res ? res.status : "?"}）`);
      const j = await res.json();
      if (!Array.isArray(j.elevation) || j.elevation.length !== chunk.length) {
        throw new Error(`標高の件数が合いません（要求 ${chunk.length} / 応答 ${j.elevation?.length}）`);
      }
      out.push(...j.elevation);
    }
    return out;
  }

