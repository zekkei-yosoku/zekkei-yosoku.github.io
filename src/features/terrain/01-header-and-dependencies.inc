/*
 * AstroNotes — 地形（DEM）
 *
 * 「その方角の地平線は何度の高さにあるか」を求める。月が地形から出てくる時刻（月 §14-16）と、
 * 富士山が手前の山に隠れていないか（富士 §19-21）の両方がこれを要る。
 *
 * **事前計算はできない。** 2026-09-07 に内蔵スポット一覧を画面から外し、利用者が
 * OpenStreetMap で世界中の任意地点を登録する形になった。地点が決め打ちでない以上、
 * 出荷時に地形を焼き込むことができない。
 *
 * そこで **要る方角だけを、その場で測って憶える**。
 *   月の出   … 月の方位のまわり ±10度ほど
 *   富士山   … 富士山の方角ひとつ
 * 全周360度を測る必要は無い。地形は変わらないので、一度測れば使い回せる。
 *
 * 方位・距離は楕円体（WGS84）の測地線（2026-10-05 まで球）。
 * 標高は Open-Meteo Elevation API（Copernicus DEM 相当・約90m）。
 * **1回のリクエストで100点まで**（2026-09-14 実測。101点以上は 400 が返る）。
 */
(function (global) {
  "use strict";

  const A = global.AstroNotesAstro
    || (typeof require !== "undefined" ? require("./astronotes-astro.js") : null);
  if (!A) throw new Error("astronotes-astro.js が先に要ります");

  const DEG = Math.PI / 180;
  const EARTH_KM = 6371.0088;
  const MAX_POINTS = 100;            // Open-Meteo の上限（実測）
  const ENDPOINT = "https://api.open-meteo.com/v1/elevation";

