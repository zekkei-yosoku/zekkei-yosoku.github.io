  // 同じ観測地点の目標を遠い順に並べる。選択中の目標以外も同じ投影を使う。
  function sceneTargets(observer, targets, { eyeM = 1.5 } = {}) {
    const seen = new Set(), out = [];
    for (const target of targets) {
      if (!target || seen.has(target.id) || !Number.isFinite(target.latitude) || !Number.isFinite(target.longitude)
          || !target.parts?.length || !Number.isFinite(target.parts[0].m)) continue;
      seen.add(target.id);
      const distanceKm = TR.distanceKm(observer.latitude, observer.longitude, target.latitude, target.longitude);
      if (!(distanceKm > 0.01)) continue;
      const azimuth = TR.bearing(observer.latitude, observer.longitude, target.latitude, target.longitude);
      const eye = (observer.elevation || 0) + eyeM;
      out.push({ target, distanceKm, azimuth, topAngle: targetAngle(distanceKm, eye, target.parts[0].m),
        outline: target.rim ? null : towerOutline(observer, target, { eyeM }) });
    }
    return out.sort((a, b) => b.distanceKm - a.distanceKm);
  }

  /** 図の座標（度）→ 方位・高さ。viewProjector の逆 */
  function viewUnprojector(az0, alt0) {
    const c = unit(az0, alt0);
    const e = [Math.cos(az0 * R), -Math.sin(az0 * R), 0];
    const n = [e[1] * c[2] - e[2] * c[1], e[2] * c[0] - e[0] * c[2], e[0] * c[1] - e[1] * c[0]];
    return (x, y) => {
      const v = [0, 1, 2].map((i) => c[i] + x * R * e[i] + y * R * n[i]);
      const L = Math.hypot(v[0], v[1], v[2]);
      return [((Math.atan2(v[0], v[1]) / R) + 360) % 360, Math.asin(v[2] / L) / R];
    };
  }

  /**
   * 逆引き（2026-10-03 ユーザー「見え方の月とか太陽の位置を調整したら、それがどこら辺の座標で撮れるのか逆引きみたいなことってできる？」）。
   * 目標から distanceKm の円の上で、時刻 at0 の近くに、円盤の中心が目標の先端から図の上で (dx, dy) 度の所に来る立つ点と時刻を解く。
   * 未知数は「目標から見た立つ点の方位」と「時刻」、条件は図の上の横と縦（Codex と相談: 距離は固定、2変数のニュートン法）。
   * 立つ高さは地面＋eyeM。解いた点の地面を elevationAt で取り直し、0.5m 以上変われば解き直す。dayMs（その日の始まり）を渡せば、その日の中の解だけ。解けなければ null
   */
  async function solveComposition(target, body, { around, distanceKm, at0, dx, dy, eyeM = 1.5, groundM = 0,
    elevationAt = null, partId = null, maxShiftMs = 4 * 3600000, dayMs = null } = {}) {
    target=partTarget(target,partId);
    const D = distanceKm;
    const pid = partId || ((target.parts || [])[0] || {}).id;
    const place = (th) => TR.destination(target.latitude, target.longitude, th, D);
    const at = (th, t, g) => {
      const p = place(th);
      const obs = { latitude: p.latitude, longitude: p.longitude, elevation: g };
      const geo = geometryFrom(obs, target, { eyeM, partId: pid });
      if (!geo) return null;
      const st = bodyAt(body, t, { ...obs, elevation: g + eyeM });
      const xy = viewProjector(geo.azimuth, geo.angle)(st.azimuth, st.apparentAltitude);
      return xy ? { r: [xy[0] - dx, xy[1] - dy], p, geo, st } : null;
    };
    let th = TR.bearing(target.latitude, target.longitude, around.latitude, around.longitude), t = at0, g = groundM;
    for (let round = 0; round < 3; round++) {
      let ok = false;
      for (let k = 0; k < 40; k++) {
        const c = at(th, t, g);
        if (!c) return null;
        if (Math.hypot(c.r[0], c.r[1]) < 5e-4) { ok = true; break; }
        const hTh = (3 / (D * 1000)) / R, hT = 5000;   // 3m ぶんの方位と5秒で傾きを測る
        const a = at(th + hTh, t, g), b = at(th, t + hT, g);
        if (!a || !b) return null;
        const j00 = (a.r[0] - c.r[0]) / hTh, j01 = (b.r[0] - c.r[0]) / hT;
        const j10 = (a.r[1] - c.r[1]) / hTh, j11 = (b.r[1] - c.r[1]) / hT;
        const det = j00 * j11 - j01 * j10;
        if (!Number.isFinite(det) || det === 0) return null;
        const dTh = -(j11 * c.r[0] - j01 * c.r[1]) / det;
        const dT = -(-j10 * c.r[0] + j00 * c.r[1]) / det;
        // 一度に動かしすぎない（方位は 20°・時刻は 30分まで）
        const s = Math.min(1, 20 / Math.max(1e-9, Math.abs(dTh)), 1800000 / Math.max(1, Math.abs(dT)));
        th += dTh * s; t += dT * s;
        if (Math.abs(t - at0) > maxShiftMs) return null;
      }
      if (!ok) return null;
      if (!elevationAt) break;
      const p = place(th);
      let g2 = null;
      try { g2 = await elevationAt(p.latitude, p.longitude); } catch { g2 = null; }
      if (!Number.isFinite(g2)) break;
      const moved = Math.abs(g2 - g) >= 0.5;
      g = g2;
      if (!moved) break;
    }
    const c = at(th, t, g);
    if (!c || Math.hypot(c.r[0], c.r[1]) > 2e-3) return null;
    // 「同じ日」を守る（dayMs はその日の始まり。日付の境目の近くで前後の日の解へ進むことがある。Codex の点検）
    if (Number.isFinite(dayMs) && (t < dayMs || t >= dayMs + 86400000)) return null;
    const eye = { latitude: c.p.latitude, longitude: c.p.longitude, elevation: g + eyeM };
    const later = bodyAt(body, t + 60000, eye).apparentAltitude;
    return { latitude: c.p.latitude, longitude: c.p.longitude, groundM: g, at: Math.round(t), azimuth: c.geo.azimuth, distanceKm: D,
      altitude: c.st.apparentAltitude, side: later < c.st.apparentAltitude ? "set" : "rise",
      sunAltitude: body === "sun" ? c.st.apparentAltitude : body === "moon" ? bodyAt("sun",t,eye).apparentAltitude : A.sun(t, eye).geometricAltitude };
  }

  // Fixed-time map guides only: retain the observer's ground/eye height. No DEM,
  // visibility search or time scan. Confirming a guide obtains its actual ground.
  function observerGuides(target,body,{at,groundM,eyeM=1.5,limb='center'}={}) {
    if(!target||![at,groundM,eyeM,target.latitude,target.longitude].every(Number.isFinite)||eyeM<0||eyeM>700)return [];
    const guides=[],seen=new Set(),sign=B?.definition?.(body)?.limbs?limbById(limb).sign:0;
    for(const part of (target.parts||[]).slice(0,12)){
      if(!part.id||seen.has(part.id)||typeof part.name!=='string'||!part.name.trim()||!Number.isFinite(part.m)||part.m<=groundM+eyeM)continue;seen.add(part.id);
      const t=partTarget(target,part.id),st=bodyAt(body,at,{latitude:t.latitude,longitude:t.longitude,elevation:part.m});
      const altitude=limbAltitude(st,sign);if(!Number.isFinite(st.azimuth)||!(altitude>0&&altitude<89.5))continue;
      let lo=.02,hi=300;if(targetAngle(lo,groundM+eyeM,part.m)<altitude||targetAngle(hi,groundM+eyeM,part.m)>altitude)continue;
      for(let i=0;i<35;i++){const mid=(lo+hi)/2;if(targetAngle(mid,groundM+eyeM,part.m)>altitude)lo=mid;else hi=mid;}
      let bearing=(st.azimuth+180)%360,distance=(lo+hi)/2;
      const sample=(b,d)=>{
        if(!(d>=.02&&d<=300))return null;const p=TR.destination(t.latitude,t.longitude,b,d),obs={...p,elevation:groundM};
        const g=geometryFrom(obs,target,{partId:part.id,eyeM}),state=bodyAt(body,at,{...obs,elevation:groundM+eyeM});
        const residual=g&&viewProjector(g.azimuth,g.angle)(state.azimuth,limbAltitude(state,sign));
        return residual&&residual.every(Number.isFinite)?{...p,residual}:null;
      };
      let result=null;
      for(let i=0;i<12;i++){
        const q=sample(bearing,distance);if(!q)break;
        if(Math.hypot(...q.residual)<.0005){result=q;break;}
        const db=.001,dd=Math.min(.001,distance*.001),a=sample(bearing+db,distance),b=sample(bearing,distance+dd);if(!a||!b)break;
        const j00=(a.residual[0]-q.residual[0])/db,j10=(a.residual[1]-q.residual[1])/db,j01=(b.residual[0]-q.residual[0])/dd,j11=(b.residual[1]-q.residual[1])/dd,det=j00*j11-j01*j10;
        if(!Number.isFinite(det)||Math.abs(det)<1e-12)break;
        const deltaB=(-j11*q.residual[0]+j01*q.residual[1])/det,deltaD=(j10*q.residual[0]-j00*q.residual[1])/det;
        let next=null;
        for(let scale=1;scale>=1/64;scale/=2){const c=sample(bearing+deltaB*scale,distance+deltaD*scale);if(c&&Math.hypot(...c.residual)<Math.hypot(...q.residual)){next={bearing:bearing+deltaB*scale,distance:distance+deltaD*scale};break;}}
        if(!next)break;bearing=next.bearing;distance=next.distance;
      }
      if(result)guides.push({latitude:result.latitude,longitude:result.longitude,partId:part.id,label:part.name.replace(/（[^）]*）/g,''),at,groundM,eyeM,approximate:true});
    }
    return guides;
  }

  function prepareAlignmentAt(observer,target,body,opts={}) {
    const view=prepareDailyView(observer,target,body,opts);
    if(opts.partId==='__whole'||opts.pointOnly)return at=>{
      const row=view(at,at)[0];return row?{...row,matched:!!row.intersects}:null;
    };
    const g=geometryFrom(observer,target,opts),obs={...observer,elevation:(observer.elevation??0)+(opts.eyeM??1.5)},sign=limbById(opts.limb||'center').sign;
    return at=>{
      const row=view(at,at)[0];if(!row)return null;
      const st=bodyAt(body,at,obs),gap=limbAltitude(st,sign)-g.angle,tolerance=Math.max(1/60,.2*st.angularRadius);
      return {...row,gap,matched:Math.abs(azDiff(st.azimuth,g.azimuth))<=tolerance&&Math.abs(gap)<=tolerance&&(st.upperAltitude??st.apparentAltitude+st.angularRadius)>0};
    };
  }
  function alignmentAt(observer,target,body,at,opts={}) {
    return prepareAlignmentAt(observer,target,body,opts)(at);
  }
  // Raw directions that bound the outline prepareDailyView projects for this observer and eye height.
  function heightVertices(observer, target, opts = {}) {
    const outline = towerOutline(observer, target, opts);
    if (!outline) { const g = geometryFrom(observer, target, opts); return g ? { vertices: [[g.azimuth, g.angle]], outline: false } : null; }
    const vertices = outline.vertices || [...(outline.points || []), ...(outline.hitPoints || []), ...(outline.hitPolygons || []).flat()];
    return { vertices, polygons:outline.vertexPolygons||outline.hitPolygons||[outline.points], outline: true };
  }

  // Footprint (convex hull on the ground, metres east/north of the target) and height range of a model.
  const modelFootprints=new WeakMap();
  function modelFootprint(target,model,top){
    const world=modelWorld(target,model);let byTop=modelFootprints.get(world);if(!byTop){byTop=new Map();modelFootprints.set(world,byTop);}
    if(byTop.has(top))return byTop.get(top);
    const places=new Set();let zlo=Infinity,zhi=-Infinity;
    for(const solid of world)for(const v of solid){places.add(v.place);const h=modelHeight(model,top,v.z);if(h<zlo)zlo=h;if(h>zhi)zhi=h;}
    const of=new Map(),xy=[...places].map(p=>{const r=TR.inverse(target.latitude,target.longitude,p.latitude,p.longitude),q=[r.km*1000*Math.sin(r.azimuth*R),r.km*1000*Math.cos(r.azimuth*R)];of.set(q,p);return q;});
    const hull=convexHull(xy),out=hull.length&&Number.isFinite(zlo)&&Number.isFinite(zhi)?{hull,places:hull.map(q=>of.get(q)),zlo,zhi,radius:xy.reduce((m,q)=>Math.max(m,Math.hypot(q[0],q[1])),0)}:null;
    if(byTop.size>=8)byTop.clear();byTop.set(top,out);return out;
  }
  const boxOf=(az,ref,lo,hi,near)=>{
    let a0=Infinity,a1=-Infinity;for(const a of az){const d=azDiff(a,ref);if(d<a0)a0=d;if(d>a1)a1=d;}
    const w=(a1-a0)/2,bulge=(w*Math.PI/90)**2/16*180/Math.PI;
    return {c:ref+(a0+a1)/2,w:w+.002,lo:lo-bulge-.002,hi:hi+bulge+.002,nearKm:near};
  };
  // Every direction prepareDailyView measures against for this observer, as an azimuth/altitude box
  // {c,w,lo,hi} (exact spherical bounds plus the great-circle bulge of the outline's edges), with the
  // distance to its nearest point. Null where it cannot be bounded cheaply (the caller then computes).
  function outlineBounds(observer,target,opts={}){
    const g=geometryFrom(observer,target,opts);if(!g)return null;
    const eyeM=opts.eyeM??1.5,heightM=opts.heightM??null,eye=(observer.elevation??0)+eyeM;
    const model=outlineModel(target);
    if(!model){
      const outline=target.rim?null:towerOutline(observer,target,{eyeM,heightM});
      if(!outline)return boxOf([g.azimuth],g.azimuth,g.angle,g.angle,g.distanceKm);
      const pts=(outline.hitPolygons||[outline.hitPoints||outline.points]).flat().filter(p=>p&&Number.isFinite(p[0])&&Number.isFinite(p[1]));
      if(!pts.length)return null;
      return boxOf([g.azimuth,...pts.map(p=>p[0])],g.azimuth,Math.min(g.angle,...pts.map(p=>p[1])),Math.max(g.angle,...pts.map(p=>p[1])),Math.max(0,g.distanceKm-.05));
    }
    const ground=target.groundM??0,top=heightM??((partOf(target,"tip")||target.parts[0]).m-ground);
    if(!(top>.5))return boxOf([g.azimuth],g.azimuth,g.angle,g.angle,g.distanceKm);
    const fp=modelFootprint(target,model,top);if(!fp)return null;
    const rel=TR.inverse(target.latitude,target.longitude,observer.latitude,observer.longitude),ox=rel.km*1000*Math.sin(rel.azimuth*R),oy=rel.km*1000*Math.cos(rel.azimuth*R);
    // Inside or next to the building: no cheap bound.
    if(rel.km*1000<=fp.radius+50)return null;
    let inside=false,dmin=Infinity;const h=fp.hull;
    for(let i=0,j=h.length-1;i<h.length;j=i++){
      const p=h[j],q=h[i];if((p[1]>oy)!==(q[1]>oy)&&ox<(q[0]-p[0])*(oy-p[1])/(q[1]-p[1])+p[0])inside=!inside;
      const dx=q[0]-p[0],dy=q[1]-p[1],len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,((ox-p[0])*dx+(oy-p[1])*dy)/len)):0;dmin=Math.min(dmin,Math.hypot(ox-p[0]-t*dx,oy-p[1]-t*dy));
    }
    if(inside||h.length<3)return null;
    const rays=fp.places.map(p=>TR.inverse(observer.latitude,observer.longitude,p.latitude,p.longitude));
    // Plane geometry around the target versus the geodesic: a relative 1e-4 and 1 m cover it.
    const dLo=Math.max(.001,Math.min(dmin/1000,...rays.map(r=>r.km))*(1-1e-4)-.001),dHi=Math.max(...rays.map(r=>r.km))*(1+1e-4)+.001;
    const hLo=ground+fp.zlo,hHi=ground+fp.zhi;
    // The elevation angle rises with the target height; along the distance it has at most one
    // maximum (a target below the eye), so its minimum is at an end and its maximum is found here.
    let lo=Math.min(targetAngle(dLo,eye,hLo),targetAngle(dHi,eye,hLo)),hi=Math.max(targetAngle(dLo,eye,hHi),targetAngle(dHi,eye,hHi));
    {let x=dLo,y=dHi;for(let k=0;k<60;k++){const m1=x+(y-x)/3,m2=y-(y-x)/3;if(targetAngle(m1,eye,hHi)<targetAngle(m2,eye,hHi))x=m1;else y=m2;}hi=Math.max(hi,targetAngle((x+y)/2,eye,hHi)+1e-9);}
    return boxOf([g.azimuth,...rays.map(r=>r.azimuth)],g.azimuth,Math.min(lo,g.angle),Math.max(hi,g.angle),dLo);
  }
  // Bound the whole silhouette in the same tangent plane as the candidate solver.
  // The rectangle also includes the origin used when an outline has no usable rings.
  function outlineScreenBounds(observer,target,g,{eyeM=1.5}={}){
    if(target.rim||!g||![g.azimuth,g.angle,g.distanceKm,observer.elevation,eyeM].every(Number.isFinite))return null;
    const model=outlineModel(target);
    if(!model){
      const outline=towerOutline(observer,target,{eyeM});
      let minX=0,maxX=0,minY=0,maxY=0;
      if(outline?.known&&!outline.schematic){
        const project=viewProjector(g.azimuth,g.angle);
        for(const ring of outline.hitPolygons||outline.polygons||[outline.hitPoints||outline.points])for(const point of ring||[]){
          const xy=project(...point);if(!xy||!xy.every(Number.isFinite))continue;
          minX=Math.min(minX,xy[0]);maxX=Math.max(maxX,xy[0]);minY=Math.min(minY,xy[1]);maxY=Math.max(maxY,xy[1]);
        }
      }
      return {minX,maxX,minY,maxY};
    }
    const center=partTarget(target,null);
    if(center.latitude!==target.latitude||center.longitude!==target.longitude)return null;
    const ground=target.groundM??0,top=(partOf(target,"tip")||target.parts[0]).m-ground;
    if(!(top>.5)||Math.abs(observer.latitude)>=85||Math.abs(target.latitude)>=85)return null;
    const footprint=modelFootprint(target,model,top);if(!footprint)return null;
    const radius=footprint.radius/1000+.002,dLo=g.distanceKm-radius,dHi=g.distanceKm+radius;
    if(dLo<=.05||dHi>100)return null;
    // In WGS84 geodesic polar coordinates within 100 km, cross-range distance
    // per radian is at least .99*d (curvature is bounded by 1/6300^2 km^-2).
    // The path from the target centre to a vertex stays outside dLo.
    const daz=radius/(.99*dLo)+.001*R;
    if(daz>=Math.PI/2)return null;
    const eye=observer.elevation+eyeM,hLo=ground+footprint.zlo,hHi=ground+footprint.zhi;
    const effectiveRadius=6371.0088*(ATM?ATM.targetK():7/6);
    const azimuthScale=Math.cos(daz),observerRadius=effectiveRadius+eye/1000,targetRadius=effectiveRadius+hHi/1000;
    if(!(observerRadius>0)||!(effectiveRadius+hLo/1000>0)||dHi>=Math.PI*effectiveRadius/2)return null;
    const turning=effectiveRadius*Math.acos(Math.min(1,targetRadius/observerRadius));
    const lo=(Math.min(targetAngle(dLo,eye,hLo),targetAngle(dHi,eye,hLo))-.001)*R;
    const hi=(Math.max(targetAngle(dLo,eye,hHi),targetAngle(dHi,eye,hHi),turning>dLo&&turning<dHi?targetAngle(turning,eye,hHi):-90)+.001)*R;
    if(![lo,hi].every(Number.isFinite)||lo< -Math.PI/2||hi>Math.PI/2)return null;
    const s0=Math.sin(g.angle*R),c0=Math.cos(g.angle*R),sLo=Math.sin(lo),sHi=Math.sin(hi),cHi=lo<=0&&hi>=0?1:Math.max(Math.cos(lo),Math.cos(hi));
    const vLo=Math.min(Math.cos(lo),Math.cos(hi))*azimuthScale,vHi=cHi;
    const dMin=Math.min(s0*sLo,s0*sHi)+c0*vLo;if(!(dMin>.1))return null;
    const x=cHi*Math.sin(daz)/dMin/R+.00001;
    const yLo=(c0*sLo+Math.min(-s0*vLo,-s0*vHi))/dMin/R-.00001;
    const yHi=(c0*sHi+Math.max(-s0*vLo,-s0*vHi))/dMin/R+.00001;
    return {minX:-x,maxX:x,minY:Math.min(0,yLo),maxY:Math.max(0,yHi)};
  }
  /// 手前の地形で目標の下が隠れるときの文（2026-11-12 ユーザー「何割とかいらない。〇〇の〇〇から下が〇〇に隠れますとかでいい」
  /// 「何メートル先のとかいらない」）。hiddenM は目標の所で地形の線が通る海抜、kind は隠すもの（堤防・土手・崖の縁・高台・山・地球の丸み）。
  /// 先端まで隠れれば見えない。先端より下の部分の名前があれば「〇〇から下」、無ければ地上の高さ（10m単位、10m未満は出さない）
  /// 2026-11-15 ユーザー「手前の建物に隠れますってもう少し表現を考えた方がいいんじゃない?」: 撮る人が知りたいのは
  /// どこまで見えるかなので、名前のある部分が2つ以上ある対象は見える側を先に言う
  /// （「天望デッキから上が見えます。地上約250mより下は手前の街並みに隠れます」）。対象の名前は、行と図が既に示している。
  function hiddenBelowText(target, hiddenM, kind) {
    const parts = (target?.parts || []).filter((p) => Number.isFinite(p.m)).sort((a, b) => b.m - a.m);
    if (!parts.length || !Number.isFinite(hiddenM) || !kind) return "";
    const round = kind === "地球の丸み";
    if (hiddenM >= parts[0].m) return round ? `${target.name}は地球の丸みで隠れて見えません` : `${target.name}は手前の${kind}に隠れて見えません`;
    const part = parts.slice(1).find((p) => p.m <= hiddenM), agl = hiddenM - target.groundM;
    if (!part && !(Number.isFinite(target.groundM) && agl >= 10)) return "";
    if (parts.length < 2) return `${target.name}の地上約${Math.round(agl / 10) * 10}mから下${round ? "は地球の丸みで隠れます" : `が手前の${kind}に隠れます`}`;
    const seen = parts.filter((p) => p.m > hiddenM), up = seen[seen.length - 1];
    const below = part ? `${part.name}から下` : `地上約${Math.round(agl / 10) * 10}mより下`;
    // 足元だけが隠れる時（一番下の名前のある部分の高さの4割未満）は「ほぼ全体」と言う。「天望デッキから上」では見える分を小さく言いすぎる。
    const whole = !part && agl < 0.4 * (parts[parts.length - 1].m - target.groundM);
    const head = whole ? "ほぼ全体" : `${up.name}${seen.length > 1 ? "から上" : "だけ"}`;
    return `${head}が見えます。${below}は${round ? "地球の丸みで" : `手前の${kind}に`}隠れます`;
  }
