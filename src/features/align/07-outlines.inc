  const compareOutlinePoint=(a,b)=>a[0]-b[0]||a[1]-b[1];
  const outlineTurn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  function convexHull(points) {
    // Mesh faces are usually triangles. Match the full hull order and its
    // treatment of collinear points without constructing two sorted arrays.
    if(points.length===3){
      let [a,b,c]=points;
      if(a&&b&&c&&Number.isFinite(a[0])&&Number.isFinite(a[1])&&Number.isFinite(b[0])&&Number.isFinite(b[1])&&Number.isFinite(c[0])&&Number.isFinite(c[1])){
        if(compareOutlinePoint(a,b)>0)[a,b]=[b,a];
        if(compareOutlinePoint(b,c)>0)[b,c]=[c,b];
        if(compareOutlinePoint(a,b)>0)[a,b]=[b,a];
        const hull=[a];
        if(!(outlineTurn(a,b,c)<=0))hull.push(b);
        hull.push(c);
        if(!(outlineTurn(c,b,a)<=0))hull.push(b);
        return hull;
      }
    }
    const p=points.filter(q=>q&&q.every(Number.isFinite)).sort(compareOutlinePoint);
    const cross=outlineTurn;
    const half=q=>{const h=[];for(const v of q){while(h.length>1&&cross(h[h.length-2],h[h.length-1],v)<=0)h.pop();h.push(v);}return h;};
    if(p.length<3)return p;
    const lo=half(p),hi=half(p.slice().reverse());lo.pop();hi.pop();return lo.concat(hi);
  }
  const castleWorldCache = new Map();
  function modelWorld(target,model){
    const ref=model.calibration?.observer;
    const bearing=ref?TR.bearing(target.latitude,target.longitude,ref.latitude,ref.longitude):model.referenceBearing;
    const key=`${model.id},${target.latitude},${target.longitude},${bearing}`;
    const cached=castleWorldCache.get(key);
    if(cached?.model===model)return cached.world;
    const places=new Map(),axis=(bearing-90)*R,depth=(bearing+180)*R;
    const mapped=new Map();
    const mapVertex=([x,y,z],index)=>{
      const vk=`${x},${y},${z}`;if(mapped.has(vk))return mapped.get(vk);
      const k=`${x},${y}`;let p=places.get(k);
      if(!p&&model.geoVertices){const [latitude,longitude]=model.geoVertices[index];p={latitude,longitude};places.set(k,p);}
      if(!p){const east=model.vertices?x:x*Math.sin(axis)+y*Math.sin(depth),north=model.vertices?y:x*Math.cos(axis)+y*Math.cos(depth);
        p=TR.destination(target.latitude,target.longitude,Math.atan2(east,north)/R,Math.hypot(east,north)/1000);places.set(k,p);}
      const result={place:p,z};mapped.set(vk,result);return result;
    };
    const world=model.vertices?(model.faces||model.triangles).map(face=>face.map(i=>mapVertex(model.vertices[i],i))):model.solids.map(solid=>solid.map(mapVertex));
    if(castleWorldCache.size>=16)castleWorldCache.clear();
    castleWorldCache.set(key,{model,world});
    return world;
  }
  const modelHeight=(model,top,z)=>model.heightMode==="translate-top"?(model.groundAnchored&&z===0?0:z+top-model.heightM):z*top/model.heightM;
  // The search asks for the same rings from one place several times (the matching time, then the sight lines). Read-only.
  const ringsCache=new Map();
  function modelOutline(observer,target,model,options={}) {
    if(!options.ringsOnly)return buildModelOutline(observer,target,model,options);
    const key=[observer.latitude,observer.longitude,observer.elevation??0,options.eyeM===undefined?1.5:options.eyeM,options.heightM??'',target.id,target.latitude,target.longitude,target.groundM??0,partOf(target,"tip")?.m??target.parts?.[0]?.m,ATM?ATM.targetK():''].join();
    const saved=ringsCache.get(key);if(saved?.model===model)return saved.rings;
    const rings=buildModelOutline(observer,target,model,options);
    if(ringsCache.size>=32)ringsCache.clear();
    ringsCache.set(key,{model,rings});return rings;
  }
  function buildModelOutline(observer,target,model,{eyeM=1.5,heightM=null,ringsOnly=false}={}) {
    const ground=target.groundM??0,top=heightM??((partOf(target,"tip")||target.parts[0]).m-ground);
    if(!(top>.5))return null;
    const world=modelWorld(target,model);
    const {km:d,azimuth:az0}=TR.inverse(observer.latitude,observer.longitude,target.latitude,target.longitude),eye=(observer.elevation??0)+eyeM;
    const sight=new Map(),projected=new Map();
    const height=z=>modelHeight(model,top,z);
    const project=vertex=>{
      if(projected.has(vertex))return projected.get(vertex);
      const {place,z}=vertex;
      let g=sight.get(place);if(!g){const ray=TR.inverse(observer.latitude,observer.longitude,place.latitude,place.longitude);g={d:ray.km,az:ray.azimuth};sight.set(place,g);}
      const result=[az0+azDiff(g.az,az0),targetAngle(g.d,eye,ground+height(z))];projected.set(vertex,result);return result;
    };
    const projectedParts=world.map(solid=>convexHull(solid.map(project)));
    const polygons=projectedParts.filter(p=>p.length>=3),hitPolygons=Number.isInteger(model.hitSolidCount)?projectedParts.slice(0,model.hitSolidCount).filter(p=>p.length>=3):polygons;
    if(ringsOnly)return {polygons,hitPolygons,known:true,schematic:false};
    const points=polygons.flat(),ang=h=>targetAngle(d,eye,ground+h);
    const basePoints=target.id==="skytree"?world.flat().filter(v=>v.z<=1).map(v=>projected.get(v)):undefined;
    // Frame the actual projection: nearer roof edges can be higher than the
    // selected aim point at the building centre. Keep geometryFrom's aim angle.
    const angles=points.map(p=>p[1]),baseAngle=angles.reduce((a,v)=>Math.min(a,v),Infinity),topAngle=angles.reduce((a,v)=>Math.max(a,v),-Infinity);
    let viewBaseAngle=baseAngle;
    if(model.viewFromTopM){
      const cutoff=Math.max(0,top-model.viewFromTopM),upper=[];
      for(const solid of world){
        for(const a of solid)if(height(a.z)>=cutoff)upper.push(project(a)[1]);
        // solids hold convex volume vertices, not an ordered surface ring.
        // All pairs include every true edge; extra chords stay inside the volume.
        const edges=model.vertices?solid.map((a,i)=>[a,solid[(i+1)%solid.length]]):solid.flatMap((a,i)=>solid.slice(i+1).map(b=>[a,b]));
        for(const [a,b] of edges){
          const ha=height(a.z),hb=height(b.z);
          if((ha<cutoff&&hb>cutoff)||(hb<cutoff&&ha>cutoff)){
            const f=(cutoff-ha)/(hb-ha);
            // Clip the 3D edge before projection, never interpolate angles.
            const place={latitude:a.place.latitude+f*(b.place.latitude-a.place.latitude),longitude:a.place.longitude+f*(b.place.longitude-a.place.longitude)};
            upper.push(targetAngle(TR.distanceKm(observer.latitude,observer.longitude,place.latitude,place.longitude),eye,ground+cutoff));
          }
        }
      }
      viewBaseAngle=upper.length?upper.reduce((a,v)=>Math.min(a,v),Infinity):ang(cutoff);
    }
    const vertexPolygons=world.map(face=>face.map(project));
    return {vertices:vertexPolygons.flat(),vertexPolygons,points,polygons,basePoints,hitPolygons,hitPoints: model.hitSolidCount?hitPolygons.flat():null,schematic:false,known:true,approximate:true,
      modelId:model.id,sourceLabel:model.sourceLabel,sourceUrl:model.sourceUrl,azimuth:az0,distanceKm:d,baseAngle,topAngle,viewBaseAngle,hiddenAngle:null};
  }

  /**
   * 塔の輪郭（方位・高さの点の並び。左の根元から上がって右へ下りる）。既定の塔は模式図、
   * 地上の高さ heightM だけ分かる建物（他の目標）は**幅を推定した四角**（schematic: true）。山（地上 0m）は null（地形から描く）
   */
  function outlineModel(target) {
    if (target.id === "tower-terror") return TERROR_MODEL;
    if (target.id === "tinkerbell" && TINKERBELL_MODEL) return TINKERBELL_MODEL;
    if (target.id === "cinderella") return CASTLE_MODEL;
    if (target.id === "tocho-building") return TOCHO_MODEL;
    const CM = global.AstroNotesCityModels || AstroNotesAlign.CITY_MODELS, TM = global.AstroNotesTowerModels || AstroNotesAlign.TOWER_MODELS;
    return CM?.[target.id] || TM?.[target.id] || null;
  }
  function towerOutline(observer, target, { eyeM = 1.5, heightM = null, ringsOnly = false } = {}) {
    const model=outlineModel(target);
    if(model)return modelOutline(observer,target,model,{eyeM,heightM,ringsOnly});
    if (target.rim) return null;   // 富士山（火口の縁のデータを持つ山）
    const ground = target.groundM ?? 0;
    const top = heightM !== null ? heightM : ((partOf(target, "tip") || (target.parts || [])[0] || {}).m ?? ground) - ground;
    if (!(top > 0.5)) return null;
    const {km:d,azimuth:az0} = TR.inverse(observer.latitude, observer.longitude, target.latitude, target.longitude);
    const eye = (observer.elevation ?? 0) + eyeM;
    let shape = TOWER_SHAPES[target.id] || null, schematic = false, outline = null;
    if (shape && shape.outline && shape.fromTop) {
      // 先端から下へ測った左右の形（ティンカーベル）。高さを直しても形は崩さず、屋根の線から下は建物の幅で埋める
      const depth = Math.max(...shape.outline.map(([, dd]) => dd)), half = shape.roofHalf;
      outline = [[-half, 0], [-half, top - depth], ...shape.outline.map(([x, dd]) => [x, top - dd]), [half, top - depth], [half, 0]];
    } else if (shape && shape.outline) {
      // 高さを直したら縦だけ伸び縮みさせる
      const k = top / Math.max(...shape.outline.map(([, h]) => h));
      outline = shape.outline.map(([x, h]) => [x, h * k]);
    } else {
      const w = Math.max(6, Math.min(25, top * 0.12));
      shape = [[0, w], [top, w]];
      schematic = true;
    }
    const ang = (h) => targetAngle(d, eye, ground + h);
    const daz = (w) => Math.atan(w / (d * 1000)) / R;
    const points = outline ? outline.map(([x, h]) => [az0 + daz(x), ang(h)])
      : [...shape.map(([h, w]) => [az0 - daz(w), ang(h)]), ...shape.slice().reverse().map(([h, w]) => [az0 + daz(w), ang(h)])];
    // 背景のドーム/ホテルを描く輪郭とは別に、像と杖だけで重なりを判定する。
    let hitPoints = null;
    if (shape?.fromTop && Number.isFinite(shape.hitFromTopM)) {
      const limit=shape.hitFromTopM, clipped=[];
      for(let i=0;i<shape.outline.length;i++){
        const a=shape.outline[i],b=shape.outline[(i+1)%shape.outline.length],insideA=a[1]<=limit,insideB=b[1]<=limit;
        if(insideA)clipped.push(a);
        if(insideA!==insideB){const k=(limit-a[1])/(b[1]-a[1]);clipped.push([a[0]+k*(b[0]-a[0]),limit]);}
      }
      hitPoints=clipped.map(([x,depth])=>[az0+daz(x),ang(top-depth)]);
    }
    const from = TOWER_SHAPES[target.id] && TOWER_SHAPES[target.id].viewFromTopM;
    // 形の材料で見えていない下の方の上端（hiddenBelowM を持つ目標だけ）。図ではそこから下を地面として塗る
    const hidden = TOWER_SHAPES[target.id] && TOWER_SHAPES[target.id].hiddenBelowM;
    const hiddenM = hidden ? hidden * top / Math.max(...TOWER_SHAPES[target.id].outline.map(([, h]) => h)) : null;
    // 図の下の端: ティンカーベルはドームと像のまわり。hiddenBelowM を持つ目標はその高さ（そこから下は地面として塗るので図に入れない）
    return { points, hitPoints, ...(target.id==="tinkerbell"?{modelId:"tinkerbell-reference-2d-fallback",sourceLabel:"写真輪郭2D・3D生成不可",approximate:true}:{}), schematic, known: !!TOWER_SHAPES[target.id], azimuth: az0, distanceKm: d,
      baseAngle: ang(0), topAngle: ang(top),
      viewBaseAngle: from ? ang(Math.max(0, top - from)) : hiddenM !== null ? ang(hiddenM) : ang(0),
      hiddenAngle: hiddenM !== null ? ang(hiddenM) : null };
  }

  /**
   * 図の範囲。**目標の大きさをそろえる**: 目標（根元から先端。ティンカーベルはドームから、城は木の線から、山は頂の少し下から）が
   * 図の高さのおよそ6割になるように取り、太陽・月は本当の比で描く（2026-10-03 ユーザー「もう少し拡大した図にして欲しい。
   * 目標物の大きさは固定化して、太陽とか月の大きさを正しい見え方になるように」「あまりにも大きくなりすぎるなら良い感じの比率に。自分で決めて」）。
   * 円盤は重なる時刻の位置を必ず入れ（include）、直径が図の高さの4割を超えるときは範囲を上へ広げる（比はごまかさず、目標の方を小さくする）
   */
  function viewWindow({ azimuth, baseAngle, topAngle, radiusDeg = 0.27, aspect = 1, include = [] }) {
    const span = Math.max(topAngle - baseAngle, 1e-6);
    // 接平面に写すと真ん中から離れた所は tan で広がるので、写したあとの長さで範囲を取る（近い塔で上の端が切れていた）
    const t = (deg) => Math.tan(deg * R) / R;
    const build = (k) => {
      let lo = baseAngle - 0.08 * span;
      let hi = lo + span / k;
      for (const a of include) { lo = Math.min(lo, a - radiusDeg * 1.5); hi = Math.max(hi, a + radiusDeg * 1.5); }
      hi = Math.max(hi, lo + radiusDeg * 5);
      const raw = (hi - lo) / 2;
      const alt0 = lo + raw;
      const halfH = Math.max(t(hi - alt0), t(alt0 - lo), raw);
      return { alt0, halfH, frac: (t(topAngle - alt0) - t(baseAngle - alt0)) / (2 * halfH) };
    };
    // 6割は**写したあとの長さで**そろえる（見上げ 29° の塔では、角度で6割にすると写したあと5割台だった。Codex の点検）
    let k = 0.62, w = build(k);
    for (let i = 0; i < 12 && w.frac < 0.615 && k < 0.95; i++) {
      const k2 = Math.min(0.95, k * 0.62 / Math.max(w.frac, 0.05));
      const w2 = build(k2);
      if (w2.frac <= w.frac + 1e-6) break;   // 円盤を入れるために広げている（目標の割合は変わらない）
      k = k2; w = w2;
    }
    return { az0: azimuth, alt0: w.alt0, halfH: w.halfH, halfW: w.halfH * aspect };
  }


