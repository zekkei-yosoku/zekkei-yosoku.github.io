  /*
   * 立つ場所の地面の標高。国土地理院の標高API（その地点で最も精度の高いDEM: 1mメッシュ（航空レーザ）→ 5m → 10m を
   * 国土地理院の側で選ぶ）。出どころは hsrc（「1m（レーザ）」など）。海は "-----" で 0m とする。
   * 2026-10-05 まで10mメッシュのタイル z13（1画素 約16m）で、鷺沼北公園の撮影地が 1mメッシュの 86.85m に対し 81.52m と出ていた。
   * 目の高さが1m違うと26km先の目標の見上げ角が0.13′変わる。
   * タイルで1m→5m→10mと探す形も試したが、候補地が多い画面の初回で標高タイルを223枚（うち404が95枚）取りに行ったのでやめた。
   * 1地点1回の小さな応答で、同時は6件まで、取った値は標高タイルと同じ置き場に30日とっておく。取れなければ10mメッシュのタイル。
   */
  const GSI_POINT = "https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php";
  const points = new Map();
  let pointActive = 0;
  let pointRetryAfter = 0;
  const pointWaiting = [];
  async function pointLimited(fn) {
    while (pointActive >= 6) await new Promise((ok) => pointWaiting.push(ok));
    pointActive++;
    try { return await fn(); } finally { pointActive--; const next = pointWaiting.shift(); if (next) next(); }
  }
  function parsePoint(j) {
    if (j && Number.isFinite(Number(j.elevation)) && j.elevation !== "") return { elevation: Number(j.elevation), source: String(j.hsrc || "") };
    if (j && j.elevation === "-----") return { elevation: 0, source: "海" };
    return null;
  }
  // Trial: share native-resolution PNGs for dense path/area samples. The 2026-10-05
  // decision above is retained: isolated points can cost more initial tile requests.
  // Confirmed source/pixel rounding matches the point API; unknown tiles use that API.
  const nativeGroundPoint=(function createNativeGroundPoint({readTile,clock=()=>Date.now()}){
 const layers=[['dem1a_png',17,'1m（レーザ）',10],['dem5a_png',15,'5m（レーザ）',10],['dem5b_png',15,'5m（写真測量）',10],['dem5c_png',15,'5m（写真測量5C）',10],['dem_png',14,'10m',100]];
 let retryAfter=0;
 const unavailable=()=>{retryAfter=clock()+30000;return null;};
 return async (latitude,longitude)=>{
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||clock()<retryAfter)return null;
  // Match the existing point request, not the unrounded caller coordinate.
  const lat=Number(latitude.toFixed(6)),lon=Number(longitude.toFixed(6));
  const positions=new Map();
  for(const [layer,z,hsrc,quantumCm] of layers){
   let p=positions.get(z);
   if(!p){
    // Keep the official client's operation order, including floor at tile edges.
    const R=128/Math.PI,x=R*(lon*Math.PI/180+Math.PI)*Math.pow(2,z),r=lat*Math.PI/180,y=(-R/2*Math.log((1+Math.sin(r))/(1-Math.sin(r)))+128)*Math.pow(2,z);
    const tx=Math.floor(x/256),ty=Math.floor(y/256);
    p={x:tx,y:ty,px:Math.floor(x-tx*256),py:Math.floor(y-ty*256)};positions.set(z,p);
   }
   let result;try{result=await readTile(z,p.x,p.y,layer);}catch{return unavailable();}
   if(result?.missing===true)continue;
   const image=result?.image;
   if(!image||image.width!==256||image.height!==256||p.px<0||p.px>=256||p.py<0||p.py>=256)return unavailable();
   const offset=(p.py*256+p.px)*4,a=image.data?.[offset],b=image.data?.[offset+1],c=image.data?.[offset+2];
   if(![a,b,c].every(n=>Number.isInteger(n)&&n>=0&&n<=255))return unavailable();
   const encoded=a*65536+b*256+c;
   if(encoded===8388608)continue;
   const cm=encoded<8388608?encoded:encoded-16777216;
   // Round integer centimetres before dividing: binary *.01 + toFixed differs
   // at exact halves. The point API reports decimetres, or metres for 10m DEM.
   const rounded=Math.floor((Math.abs(cm)+quantumCm/2)/quantumCm)/(100/quantumCm);
   // Preserve the API's negative zero for a negative centimetre value rounding
   // to zero; JSON serialization of the existing disk cache still normalizes it.
   return {elevation:cm<0?-rounded:rounded,hsrc};
  }
  // Only all five confirmed absent/nodata sources establish the API's no-data.
  return {elevation:'-----',hsrc:''};
 };
})({readTile:async(z,x,y,layer)=>{
    const pending=loadTile(z,x,y,layer,true),image=await pending,availability=tileAvailability.get(pending);
    return image&&availability?.verified?{image}:{missing:availability?.missing===true};
  }});
  async function groundElevation(lat, lon, { withSource = false, fetchImpl = global.fetch } = {}) {
    if (!inJapan(lat, lon)) return null;
    const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
    if (!points.has(key)) {
      points.set(key, (async () => {
        const url = `${GSI_POINT}?lon=${lon.toFixed(6)}&lat=${lat.toFixed(6)}&outtype=JSON`;
        const store = demStore();
        let cache = null;
        if (store) {
          try {
            cache = await store.open(DEM_CACHE);
            const hit = await cache.match(url), at = hit ? Number(hit.headers.get(DEM_AT)) : NaN;
            if (hit && Date.now() - at < DEM_TTL_MS && Date.now() >= at) { const v = parsePoint(await hit.json()); if (v) return v; }
          } catch { cache = null; }
        }
        // Preserve explicit injected point providers. Normal callers first share
        // native-resolution PNGs, and keep the same point URL/cache/source contract.
        if(typeof fetchImpl==='function'&&fetchImpl===global.fetch){
          const j=await nativeGroundPoint(lat,lon),v=j?parsePoint(j):null;
          if(v){
            if(cache){try{
              await cache.put(url,new Response(JSON.stringify(j),{status:200,headers:{"content-type":"application/json",[DEM_AT]:String(Date.now())}}));
              pruneDemCache(cache);
            }catch{/* A cache write failure must not discard a verified value. */}}
            return v;
          }
        }
        try {
          const res = typeof fetchImpl === "function" ? await pointLimited(async () => {
            // APIが応答しないと線と候補地がいつまでも終わらない。
            // 失敗後30秒はタイルへ回し、数百地点で同じ失敗を繰り返さない。
            if (Date.now() < pointRetryAfter) return null;
            try {
              const r = await fetchImpl(url, { signal: global.AbortSignal?.timeout(8000) });
              if (!r?.ok && (r?.status === 429 || r?.status >= 500)) pointRetryAfter = Date.now() + 30000;
              return r;
            } catch { pointRetryAfter = Date.now() + 30000; return null; }
          }) : null;
          if (res && res.ok) {
            const j = await res.json(), v = parsePoint(j);
            if (v) {
              if (cache) {
                try {
                  await cache.put(url, new Response(JSON.stringify(j), { status: 200, headers: { "content-type": "application/json", [DEM_AT]: String(Date.now()) } }));
                  pruneDemCache(cache);
                } catch { /* 憶えられなくても今回の値は返す */ }
              }
              return v;
            }
          }
        } catch { /* 下の10mメッシュへ */ }
        const t = await sampleTile(lat, lon, 17);
        return t === undefined ? null : { elevation: t === null ? 0 : t, source: t === null ? "海" : "標高タイル" };
      })());
      const pending = points.get(key);
      pending.then((v) => { if (!v && points.get(key) === pending) points.delete(key); });
      while (points.size > 3000) points.delete(points.keys().next().value);
    }
    const v = await points.get(key);
    return v ? (withSource ? v : v.elevation) : null;
  }

  /**
   * 標高をまとめて引く。**日本国内なら標高タイル（最も精度の高い層）、外なら Open-Meteo。**
   * タイルは1枚65536点ぶんなので、まとまった範囲を見るときに桁違いに速い。
   * `from`（観測点）を渡すと、近い点ほど細かいズームで読む（zoomFor）。
   */
// Keep every requested coordinate, zoom, pixel and DEM fallback. Await once per
// tile, rather than creating several promises for each of its sampled pixels.
function createExactTerrainBatch({inJapan,tileXf,tileYf,loadTile,pixelToElevation}) {
 return async function sampleTiles(points,zooms) {
  const out=new Array(points.length).fill(undefined),ten=new Array(points.length);
  let pending=[];
  for(let i=0;i<points.length;i++)if(inJapan(points[i].latitude,points[i].longitude))pending.push(i);
  for(const [layer,maxZ] of [['dem1a_png',17],['dem5a_png',15],['dem_png',14],['dem5b_png',15],['dem5c_png',15]]) {
   if(!pending.length)break;
   const groups=new Map(),values=new Array(points.length);
   for(const i of pending) {
    const p=points[i],z=Math.min(zooms[i],maxZ),fx=tileXf(p.longitude,z),fy=tileYf(p.latitude,z),x=Math.floor(fx),y=Math.floor(fy),key=z+'/'+x+'/'+y;
    let group=groups.get(key);if(!group){group={z,x,y,points:[]};groups.set(key,group);}
    group.points.push(i,fx,fy);
   }
   await Promise.all([...groups.values()].map(async group=>{
    const img=await loadTile(group.z,group.x,group.y,layer);
    if(!img)return;
    for(let at=0;at<group.points.length;at+=3){
     const i=group.points[at],fx=group.points[at+1],fy=group.points[at+2];
     const px=Math.min(img.width-1,Math.floor((fx%1)*img.width));
     const py=Math.min(img.height-1,Math.floor((fy%1)*img.height));
     const n=(py*img.width+px)*4;
     values[i]=pixelToElevation(img.data[n],img.data[n+1],img.data[n+2]);
    }
   }));
   const next=[];
   for(const i of pending){
    const v=values[i];
    if(layer==='dem_png'){
     if(!Number.isFinite(v)){out[i]=v;continue;}
     ten[i]=v;next.push(i);
    }else if(Number.isFinite(v))out[i]=v;
    else if(layer==='dem5c_png')out[i]=ten[i];
    else next.push(i);
   }
   pending=next;
  }
  return out;
 };
}

  function currentRidgeTile(layer,z,x,y) {
    const key=(layer==='dem_png'?'':layer+'/')+z+'/'+x+'/'+y;
    const pending=tiles.get(key),entry=pending&&tileAvailability.get(pending);
    return entry?.image||entry?.missing===true?entry:null;
  }
  function ridgeSampleCoverage(from,box,range,base) {
    const x0=tileXf(box.west,0),x1=tileXf(box.east,0);
    const y0=tileYf(box.north,0),y1=tileYf(box.south,0);
    return point=>{
      if(!inJapan(point.latitude,point.longitude))return false;
      const x=tileXf(point.longitude,0),y=tileYf(point.latitude,0);
      if(!(x>=x0&&x<=x1&&y>=y0&&y<=y1))return false;
      const z=zoomFor(from,point,base);
      return z>=range.min&&z<=range.max;
    };
  }
  const sampleTiles=createExactTerrainBatch({inJapan,tileXf,tileYf,loadTile,pixelToElevation});
  async function elevations(points, opts = {}) {
    if (!points.length) return [];
    if (points.every((p) => inJapan(p.latitude, p.longitude)) && typeof Image !== "undefined") {
      const base = opts.zoom ?? 11;
      const raw = points.length<32 && !opts.indexedExactBatch ? await Promise.all(points.map((p) => sampleTile(p.latitude, p.longitude, zoomFor(opts.from, p, base)))) : await sampleTiles(points,points.map(p=>zoomFor(opts.from,p,base)));
      // 読めたタイルの「標高なし」画素は海なので 0m（海面）とする。
      // 以前は Open-Meteo で埋め直していて、富士市では全周 816点が海で 100点ずつ 9回叩き、
      // 本番で 429 が続いて地形の地平線ごと失敗していた（2026-09-22）。
      const out = raw.map((v) => (v === null ? 0 : v === undefined ? null : v));
      if (out.every((v) => v !== null)) return out;
      // タイルが取れなかった点だけ Open-Meteo で埋める（海だけの区画は 404）
      const missing = points.filter((_, i) => out[i] === null);
      const filled = await fetchElevations(missing, opts);
      let k = 0;
      return out.map((v) => (v === null ? filled[k++] : v));
    }
    return fetchElevations(points, opts);
  }

