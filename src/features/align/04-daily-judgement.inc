  const azDiff = (a, b) => ((a - b + 540) % 360) - 180;

  /**
   * 観測者から見た頂の稜線（火口の縁）。縁の点ごとに方位と見上げ角を出し、
   * 方位の近いものの一番上を稜線とする。幅の無い目標は null。
   * @returns {{azimuth, min, max, at(rel)}} azimuth は縁の中心の方位、min/max は稜線の左右の端（中心からの差[度]）
   */
  function rimOutline(obs, target) {
    const rim = target && target.rim;
    if (!rim) return null;
    const {km:d0,azimuth:az0} = TR.inverse(obs.latitude, obs.longitude, rim.latitude, rim.longitude);
    const list = rimPoints(rim).map((p) => {
      const {km:d,azimuth} = TR.inverse(obs.latitude, obs.longitude, p.latitude, p.longitude);
      return { rel: azDiff(azimuth, az0),
               ang: targetAngle(d, obs.elevation ?? 0, p.m) };
    }).sort((a, b) => a.rel - b.rel);
    // 20m 格子なので、その距離で 15m ぶんの幅の中の一番上を取る
    const bin = Math.atan(0.015 / Math.max(0.5, d0)) / DEG;
    const rels = list.map((x) => x.rel);
    const lower = (x) => { let lo = 0, hi = rels.length; while (lo < hi) { const m = (lo + hi) >> 1; if (rels[m] < x) lo = m + 1; else hi = m; } return lo; };
    return {
      azimuth: az0, min: rels[0], max: rels[rels.length - 1],
      at(rel) {
        let best = null;
        for (let i = lower(rel - bin); i < list.length && list[i].rel <= rel + bin; i++) {
          if (best === null || list[i].ang > best) best = list[i].ang;
        }
        return best;
      },
    };
  }

  /**
   * 天体が狙う方位を横切った瞬間 `at0` の重なり方。
   * 頂が輪（火口の縁）なら、天体が縁の左右の端のあいだを渡るあいだに、
   * 中心（乗る・隠れるは半径ぶんずらした点）が**稜線に届くか**を見る。
   * 届けば差は 0 で、時刻はその瞬間（頂に沈む／頂から出る）。届かなければ一番近づいたときの差。
   */
  function judge(body, at0, obs, angle, sign, outline) {
    const st0 = bodyAt(body, at0, obs);
    if (!outline) return { at: at0, gap: limbAltitude(st0,sign) - angle, st: st0 };
    const a = bodyAt(body, at0 - 60000, obs), b = bodyAt(body, at0 + 60000, obs);
    const rate = azDiff(b.azimuth, a.azimuth) / 120000;          // 方位の動き[度/ms]
    if (!rate) return { at: at0, gap: limbAltitude(st0,sign) - angle, st: st0 };
    const tA = at0 + outline.min / rate, tB = at0 + outline.max / rate;
    const t0 = Math.min(tA, tB), t1 = Math.max(tA, tB);
    const f = (t) => {
      const st = bodyAt(body, t, obs);
      const ridge = outline.at(azDiff(st.azimuth, outline.azimuth));
      return ridge === null ? null : { t, st, v: limbAltitude(st,sign) - ridge };
    };
    const n = 48;
    let prev = null, best = null;
    for (let i = 0; i <= n; i++) {
      const cur = f(t0 + (t1 - t0) * i / n);
      if (!cur) continue;
      if (!best || Math.abs(cur.v) < Math.abs(best.v)) best = cur;
      if (prev && Math.sign(prev.v) !== Math.sign(cur.v)) {
        let lo = prev, hi = cur;
        for (let k = 0; k < 20; k++) {
          const mid = f((lo.t + hi.t) / 2);
          if (!mid) break;
          if (Math.sign(mid.v) === Math.sign(lo.v)) lo = mid; else hi = mid;
        }
        const at = (lo.t + hi.t) / 2, st = bodyAt(body, at, obs);
        // 縁の左右の真ん中からどれだけ外れた所か。**内側の6割なら「ど真ん中」、外側なら「重なる」**
        // （頂の端の肩に沈む日まで「ど真ん中」と言わない）。同じ回の中で代表の日を選ぶのにも使う。
        // 高尾山では 12/19〜12/24 が「ど真ん中」になり、よく知られた「冬至の前後」と合う
        const half = (outline.max - outline.min) / 2;
        const off = Math.abs(azDiff(st.azimuth, outline.azimuth) - (outline.min + outline.max) / 2);
        return { at, gap: 0, st, off, rank: off <= 0.6 * half ? "center" : "overlap" };
      }
      prev = cur;
    }
    // 中心が稜線に届かなかった。**届かない以上「ど真ん中」とは言わない**（円盤の一部が縁に掛かるだけ）
    const miss = best ? { at: best.t, gap: best.v, st: best.st }
      : { at: at0, gap: limbAltitude(st0,sign) - angle, st: st0 };
    const r = rankOf(miss.gap, miss.st.angularRadius);
    return { ...miss, rank: r === "center" ? "overlap" : r };
  }

  /**
   * その地点で、次に重なる日を並べる（「ダイヤモンド◯◯一覧」「パール◯◯一覧」）。
   * 判定は `AstroNotesFuji.alignments()` と同じ考え方で、幾何だけ目標ごとに作る。
   */
  function upcoming(observer, target, body, opts = {}) {
    const { from = Date.now(), days = 400, limit = 6, limb = "center", stepMs = null, groupDays = true } = opts;
    const g = geometryFrom(observer, target, opts);
    if (!g) return [];
    const sign = limbById(limb).sign;
    const step = stepMs ?? (body === "moon" ? 900000 : 600000);
    const obs = { latitude: observer.latitude, longitude: observer.longitude,
                  elevation: (observer.elevation ?? 0) + (opts.eyeM ?? 1.5) };
    const outline = rimOutline(obs, target);
    const aimAz = { azimuth: outline ? outline.azimuth : null };
    const out = [];
    let group = null;
    for (let i = 0; i < days && out.length < limit; i++) {
      const dayMs = from + i * 86400000;
      // その日、天体が目標の方位を横切る時刻
      let prev = null;
      for (let t = dayMs; t <= dayMs + 86400000; t += step) {
        const diff = azDiff(bodyAt(body, t, obs).azimuth, aimAz.azimuth ?? g.azimuth);
        if (prev && Math.sign(prev.diff) !== Math.sign(diff) && Math.abs(diff - prev.diff) < 90) {
          let lo = prev.t, hi = t, loDiff = prev.diff;
          for (let k = 0; k < 36; k++) {
            const mid = (lo + hi) / 2;
            const md = azDiff(bodyAt(body, mid, obs).azimuth, aimAz.azimuth ?? g.azimuth);
            if (Math.sign(md) === Math.sign(loDiff)) { lo = mid; loDiff = md; } else hi = mid;
          }
          const j = judge(body, (lo + hi) / 2, obs, g.angle, sign, outline);
          const { at, gap, st } = j;
          const within = Math.abs(gap) <= (extended(body) ? st.angularRadius + 0.5 : 2 * st.angularRadius);
          // 地平線の下の天体は建物に重なって見えない（高い所では建物の足元が地平線より下に来る）
          if (within && st.apparentAltitude > Math.max(-1, A.seaHorizonAngle(obs.elevation ?? 0) - st.angularRadius)) {
            const later = bodyAt(body, at + 60000, obs).apparentAltitude;
            const row = { at, azimuth:st.azimuth, targetAzimuth:g.azimuth, targetAltitude:g.angle, gap, radius: st.angularRadius,
              rank: j.rank || rankOf(gap, st.angularRadius),
              side: later < st.apparentAltitude ? "set" : "rise",
              altitude: st.apparentAltitude,
              illuminated: body === "moon" ? st.illuminatedFraction : null,
              sunAltitude: body === "sun" ? null : body === "moon" ? bodyAt("sun",at,obs).apparentAltitude : A.sun(at, obs).geometricAltitude };
            if (!opts.acceptEvent || opts.acceptEvent(row)) {
            row.off = j.off ?? 0;
            // カレンダーでは各日を返す。既存の候補帯は連続日を代表日にまとめる。
            if (groupDays && group && at - group.last <= 40 * 3600000) {
              group.last = at;
              // 差が同じ（どちらも頂に届く）なら、縁の真ん中に近い日を代表にする
              if (Math.abs(row.gap) < Math.abs(group.best.gap)
                || (row.gap === group.best.gap && row.off < group.best.off)) group.best = row;
              if (row.rank !== "graze") group.solid.push(row);
            } else {
              if (group) out.push(group);
              group = { best: row, first: at, last: at, solid: row.rank !== "graze" ? [row] : [] };
            }
            }
          }
        }
        prev = { t, diff };
      }
    }
    if (group && out.length < limit) out.push(group);
    return out.slice(0, limit).map((x) => ({
      ...x.best, distanceKm: g.distanceKm, targetAngle: g.angle, targetTopM: g.topM,
      from: x.solid.length ? x.solid[0].at : x.best.at,
      to: x.solid.length ? x.solid[x.solid.length - 1].at : x.best.at,
      dayCount: Math.max(1, x.solid.length),
    }));
  }

  // 写真の見え方は先端の一致に限定しない。建物の輪郭全体と円盤の距離。
  function polygonDistance(point, polygon) {
    let inside = false, distance = Infinity;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[j], b = polygon[i];
      if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
      const dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
      const u = len ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / len)) : 0;
      distance = Math.min(distance, Math.hypot(point[0] - a[0] - u * dx, point[1] - a[1] - u * dy));
    }
    return inside ? 0 : distance;
  }
  function cameraFrame(focalMm, sensorWidth = 36, sensorHeight = 24, portrait = false) {
    if (!Number.isFinite(focalMm) || focalMm < 8 || focalMm > 2000 || !Number.isFinite(sensorWidth) || !Number.isFinite(sensorHeight) || !(sensorWidth > 0 && sensorHeight > 0)) return null;
    const w = portrait ? sensorHeight : sensorWidth, h = portrait ? sensorWidth : sensorHeight;
    return { halfW: w / (2 * focalMm) / R, halfH: h / (2 * focalMm) / R,
      horizontalDeg: 2 * Math.atan(w / (2 * focalMm)) / R, verticalDeg: 2 * Math.atan(h / (2 * focalMm)) / R };
  }
  // Observer/target geometry is invariant across a candidate search. Prepare once per search.
  const visibleBetter = (e, b) => e.intersects !== b.intersects ? e.intersects : e.distanceToTarget < b.distanceToTarget;
  function prepareDailyView(observer, target, body, opts = {}) {
    const g = geometryFrom(observer, target, opts);
    if (!g) return () => [];
    const obs = { ...observer, elevation: (observer.elevation ?? 0) + (opts.eyeM ?? 1.5) };
    const mountainRidge=Array.isArray(opts.ridge)?opts.ridge:null;
    if(mountainRidge&&(mountainRidge.length<2||mountainRidge.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))))throw Error('山の稜線を取得できません');
    // ridgeBase：山頂付近だけで判定するときの下端の高さ（既定は地平線0°。2026-10-20）
    const ridgeBase=Number.isFinite(opts.ridgeBase)?opts.ridgeBase:0;
    const hasMountainRidge=!!mountainRidge;
    let centerAlt,project,polygons,hasOutline,approximate;
    {
    const outline = opts.pointOnly ? null : mountainRidge ? {viewBaseAngle:ridgeBase,topAngle:g.angle,hitPolygons:[[...mountainRidge,[mountainRidge.at(-1)[0],ridgeBase],[mountainRidge[0][0],ridgeBase]]]} :
    opts.silhouette ? {viewBaseAngle:opts.silhouette.viewBaseAngle,topAngle:opts.silhouette.topAngle,
    approximate:!!opts.silhouette.approximate,hitPolygons:[opts.silhouette.polygon]} : towerOutline(observer, target, opts);
    centerAlt = outline ? (outline.viewBaseAngle + outline.topAngle) / 2 : g.angle;
    project = viewProjector(g.azimuth, centerAlt);
    polygons = outline ? (outline.hitPolygons || [outline.hitPoints || outline.points]).map(poly=>poly.map(([a,h])=>project(a,h)).filter(Boolean)).filter(poly=>poly.length>=3) : null;
    hasOutline=!!outline;approximate=!!outline?.approximate;
    }
    const distanceToPolygons=polygons?(function prepareExactPolygonDistance(polygons,polygonDistance,scaledDistance){
 const boxes=polygons.map(poly=>({minX:Math.min(...poly.map(p=>p[0])),maxX:Math.max(...poly.map(p=>p[0])),minY:Math.min(...poly.map(p=>p[1])),maxY:Math.max(...poly.map(p=>p[1]))}));
 const combine=indices=>{
  const out={minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity};
  for(const i of indices){const b=boxes[i];out.minX=Math.min(out.minX,b.minX);out.maxX=Math.max(out.maxX,b.maxX);out.minY=Math.min(out.minY,b.minY);out.maxY=Math.max(out.maxY,b.maxY);}
  return out;
 };
 function build(indices){
  const box=combine(indices);
  if(indices.length<=8)return {box,indices};
  // Preserve original face order. Reordering can change legacy floating-point
  // cancellation and the running minimum used by the existing skip condition.
  const mid=Math.floor(indices.length/2);
  return {box,left:build(indices.slice(0,mid)),right:build(indices.slice(mid))};
 }
 const tree=polygons.length>16&&boxes.every(b=>Object.values(b).every(Number.isFinite))?build(polygons.map((_,i)=>i)):null;
 const measure=(center,ratio)=>{
  const point=[center[0],center[1]/ratio];let nearest=Infinity;
  const lower=(box,group=false)=>{
   const dx=Math.max(box.minX-point[0],0,point[0]-box.maxX),dy=Math.max(box.minY/ratio-point[1],0,point[1]-box.maxY/ratio);
   const distance=Math.hypot(dx,dy);
   // Leave a generous rounding cushion ONLY in the group rejection bound.
   // This can visit extra faces; the original leaf bound/distance stays exact.
   return group?(Number.isFinite(distance)?distance*(1-1e-12):Math.max(dx,dy)):distance;
  };
  const evaluate=i=>{
   if(lower(boxes[i])>nearest+1e-10)return;
   if(ratio!==1&&scaledDistance)nearest=Math.min(nearest,scaledDistance(point,polygons[i],ratio));
   else{
    const poly=ratio===1?polygons[i]:polygons[i].map(p=>[p[0],p[1]/ratio]);
    nearest=Math.min(nearest,polygonDistance(point,poly));
   }
  };
  function visit(node,bound){
   if(bound>nearest+1e-10||nearest===0)return;
   if(node.indices){for(const i of node.indices){evaluate(i);if(nearest===0)break;}return;}
   visit(node.left,lower(node.left.box,true));visit(node.right,lower(node.right.box,true));
  }
  if(tree&&ratio>0&&Number.isFinite(ratio)&&point.every(Number.isFinite))visit(tree,lower(tree.box,true));
  else for(let i=0;i<polygons.length;i++){evaluate(i);if(nearest===0)break;}
  return nearest;
 };
 measure.bounds=tree?.box||combine(boxes.keys());
 return measure;
})(polygons,polygonDistance,function exactScaledPolygonDistance(point,polygon,ratio){
 let inside=false,distance=Infinity;
 if(!polygon.length)return distance;
 let ax=polygon[polygon.length-1][0],ay=polygon[polygon.length-1][1]/ratio;
 for(let i=0;i<polygon.length;i++){
  const bx=polygon[i][0],by=polygon[i][1]/ratio;
  if((ay>point[1])!==(by>point[1])&&point[0]<(bx-ax)*(point[1]-ay)/(by-ay)+ax)inside=!inside;
  const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy;
  const u=len?Math.max(0,Math.min(1,((point[0]-ax)*dx+(point[1]-ay)*dy)/len)):0;
  distance=Math.min(distance,Math.hypot(point[0]-ax-u*dx,point[1]-ay-u*dy));
  ax=bx;ay=by;
 }
 return inside?0:distance;
}):null;
    const evaluate = (at, st = bodyAt(body, at, obs)) => {
      const xy = project(st.azimuth, st.apparentAltitude);
      const radius = Math.tan(st.angularRadius * R) / R;
      const upper=project(st.azimuth,st.upperAltitude??st.apparentAltitude+st.angularRadius),lower=project(st.azimuth,st.lowerAltitude??st.apparentAltitude-st.angularRadius);
      const ratio=Number.isFinite(st.upperRadius)&&radius>0&&upper&&lower?Math.max(.1,Math.abs(upper[1]-lower[1])/(2*radius)):1;
      const center=xy?[xy[0],Number.isFinite(st.upperRadius)&&upper&&lower?(upper[1]+lower[1])/2:xy[1]]:null;
      const distance = center ? (polygons ? distanceToPolygons(center,ratio) : Math.hypot(center[0],center[1]/ratio)) : Infinity;
      return { at, azimuth:st.azimuth, targetAzimuth:g.azimuth, targetAltitude:g.angle, gap: st.apparentAltitude - g.angle, radius: st.angularRadius, distanceToTarget: distance, approximate,
        intersects: distance <= radius && (st.upperAltitude??st.apparentAltitude+st.angularRadius) > 0,
        nearTarget: distance <= (extended(body) ? radius + 0.5 : 2 * radius) && st.apparentAltitude + st.angularRadius > 0,
        altitude: st.apparentAltitude, illuminated: body === "moon" ? st.illuminatedFraction : null,
      };
    };
    // Sun altitude and motion labels are only needed for returned events, not every scan sample.
    const complete = row => ({...row,
      ...(distanceToPolygons?.bounds?{targetPosition:(()=>{const b=distanceToPolygons.bounds,p=project(row.azimuth,row.altitude);return p?{
        x:(p[0]-b.minX)/(b.maxX-b.minX),y:(p[1]-b.minY)/(b.maxY-b.minY)}:null;})()}:{}),
      sunAltitude: body === "sun" ? row.altitude : body === "moon" ? bodyAt("sun",row.at,obs).apparentAltitude : A.sun(row.at, obs).geometricAltitude,
      side: bodyAt(body,row.at+60000,obs).apparentAltitude < row.altitude ? "set" : "rise"});
    const run = (dayMs, at = null) => {
    if(Number.isFinite(at))return [complete(evaluate(at))];
    const end = dayMs + 86400000, crossings = [];
    let previous = null, nearest = null;
    // 全天の軌道も確認し、目標の方位を横切らない日にも最接近を返す。
    for (let at = dayMs; at <= end; at += 600000) {
      const st = bodyAt(body, at, obs), diff = azDiff(st.azimuth, g.azimuth), row = evaluate(at, st);
      if (at < end && (!nearest || visibleBetter(row, nearest))) nearest = row;
      if (at === dayMs && Math.abs(diff) < 1e-9) crossings.push(row);
      if (previous && Math.abs(previous.diff) > 1e-9 && (at < end || Math.abs(diff) > 1e-9) && Math.sign(diff) !== Math.sign(previous.diff) && Math.abs(diff - previous.diff) < 90) {
        let lo = previous.at, hi = at, sign = previous.diff;
        for (let k = 0; k < 28; k++) {
          const mid = (lo + hi) / 2, d = azDiff(bodyAt(body, mid, obs).azimuth, g.azimuth);
          if (Math.sign(d) === Math.sign(sign)) lo = mid; else hi = mid;
        }
        let best = evaluate((lo + hi) / 2);
        // 横切る瞬間の前後も見る。円盤が建物の横の縁だけに掛かる日を落とさない。
        if (hasOutline) for (let dt = -600000; dt <= 600000; dt += 20000) {
          const t = (lo + hi) / 2 + dt;
          if (t < dayMs || t >= end) continue;
          const e = evaluate(t);
          if (visibleBetter(e, best)) best = e;
        }
        if (best.at >= dayMs && best.at < end) crossings.push(best);
      }
      previous = { at, diff };
    }
    if ((!crossings.length || hasMountainRidge) && nearest) {
      const lo = Math.max(dayMs, nearest.at - 600000), hi = Math.min(end - 1, nearest.at + 600000);
      for (let at = lo; at <= hi; at += 20000) { const e = evaluate(at); if (visibleBetter(e, nearest)) nearest = e; }
      if(hasMountainRidge){
        // The sloping skyline can intersect far from the summit's azimuth crossing.
        const i=crossings.findIndex(row=>Math.abs(row.at-nearest.at)<3*3600000);
        if(i<0)crossings.push(nearest);
        else if(visibleBetter(nearest,crossings[i])||(nearest.intersects===crossings[i].intersects&&nearest.distanceToTarget===crossings[i].distanceToTarget&&nearest.at<crossings[i].at))crossings[i]=nearest;
      }else crossings.push(nearest);
    }
    if (extended(body)||opts.pointOnly) {
      const refine = row => {
        const windowMs=opts.pointOnly?600000:20000;
        let lo=Math.max(dayMs,row.at-windowMs),hi=Math.min(end-1,row.at+windowMs);
        const ratio=(Math.sqrt(5)-1)/2;
        let x=hi-ratio*(hi-lo),y=lo+ratio*(hi-lo),a=evaluate(x),b=evaluate(y);
        for(let i=0;i<32;i++) {
          if(a.distanceToTarget<=b.distanceToTarget){hi=y;y=x;b=a;x=hi-ratio*(hi-lo);a=evaluate(x);}
          else{lo=x;x=y;a=b;y=lo+ratio*(hi-lo);b=evaluate(y);}
        }
        const best=a.distanceToTarget<=b.distanceToTarget?a:b;
        return best.distanceToTarget<row.distanceToTarget?best:row;
      };
      for(let i=0;i<crossings.length;i++) crossings[i]=refine(crossings[i]);
    }
    return crossings.sort((a, b) => a.at - b.at).map(complete);
    };
    run.heightGeometry=Object.freeze({azimuth:g.azimuth,angle:g.angle,centerAlt,ridge:hasMountainRidge,ridgeBase:hasMountainRidge?ridgeBase:null,outline:hasOutline,partId:opts.partId??null,heightM:opts.heightM??null,eyeM:opts.eyeM??1.5});
    return run;
  }
  function dailyView(observer, target, body, dayMs, opts = {}) {
    return prepareDailyView(observer,target,body,opts)(dayMs,opts.at);
  }

  function buildingUpcoming(observer, target, body, { from = Date.now(), days = 400, limit = 4, partId = null } = {}) {
    const start = Math.floor((from + 9 * 3600000) / 86400000) * 86400000 - 9 * 3600000, out = [];
    for (let i = 0; i < days && out.length < limit; i++) {
      const row = dailyView(observer, target, body, start + i * 86400000, { partId })
        .find((e) => e.at >= from && e.intersects && (body !== "moon" || e.sunAltitude < 0));
      if (row) out.push(row);
    }
    return out;
  }

  // ---------------------------------------------------------------- その日の候補地（2026-09-30）
  /*
   * 線だけでは「どこへ行けばよいか」が分からない（ユーザー指摘「月丼みたいに候補地を出して」）。
   * **立てる場所**（展望地・山頂・峠・橋・公園・海岸・展望台）の中から、その日の線に掛かるものを拾い、
   * そこに立ったとして**重なるかを1つずつ解き直す**。線は標高をならして引いているので、
   * 山頂のように周りより高い場所では、本当に重なる位置が線から横にずれる（50km先の山頂で数百m）。
   *
   * 場所の形で、立つ位置の決め方が違う。
   *   点（展望地・山頂・峠・展望台）… その点に立つ。動かさない
   *   線（橋・桟橋）                … 橋の上で重なる点を探す（両端で天体の上下が入れ替われば挟んで解く）
   *   面（公園・海岸）              … 線が通る区間の中ほどに立ち、重なるよう横へ1歩直す（面の外へは出ない）
   */

