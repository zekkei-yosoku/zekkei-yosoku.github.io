import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const {drawWalkingArea}=createRequire(import.meta.url)('./src/features/explore/layout.js');
// 2026-12-29 ユーザー「この位置に移動が押せないのは?」: 公園の外周を歩ける道と同じ青で描き、道に見えていた。
test('公園の外周は点線で、歩ける道の青い実線と見分けられる',()=>{
 const strokes=[];let dash=[];const ctx={save(){},restore(){},beginPath(){},closePath(){},moveTo(){},lineTo(){},fill(){},setLineDash:v=>{dash=v;},stroke(){strokes.push({colour:this.strokeStyle,width:this.lineWidth,dashed:dash.length>0});}};
 const ring=[[0,0],[1,0],[1,1],[0,0]];drawWalkingArea(ctx,(lat,lon)=>[lon,lat],{boundary:[[ring]],geometry:{lines:[[[0,0],[1,1]]],polygons:[]}});
 const path=strokes.at(-1),outer=strokes.slice(0,-1);assert(outer.length>0&&!path.dashed);
 for(const o of outer){assert(o.dashed);assert.notEqual(o.colour,path.colour);assert(o.width<path.width);}
});
