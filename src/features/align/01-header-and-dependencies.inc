/*
 * AstroNotes — ダイヤモンド／パールの「どこから見えるか」
 *
 * 富士山の詳細に出している `AstroNotesFuji.alignments()` は「この地点でいつか」。
 * こちらは逆で、**日付を決めて、その日に重なる観測点の並び（線）**を出す。
 *
 * 考え方は1つだけ。
 *   目標までの距離が決まれば、目標の先端を見上げる角度が決まる。
 *   その高度を天体が通る時刻が決まり、そのときの天体の方位が決まる。
 *   観測者は、目標から見てその方位の**反対側**にいる。
 * 距離を変えながらこれを解くと、観測点が並んで線になる。
 *
 * 観測者の標高で見上げ角が変わるので、標高タイルを読んで解き直す（2回）。
 * 天体の位置は観測者の場所でわずかに変わるので、そこも解き直す。
 *
 * 答え合わせ: 2026-12-22 の富士山の線は**高尾山から 0.2km**（16:09）を通る。
 * 高尾山の冬至のダイヤモンド富士と一致する。
 */
(function (global) {
  "use strict";

  const A = global.AstroNotesAstro || (typeof require !== "undefined" ? require("./astronotes-astro.js") : null);
  const TM = global.AstroNotesTowerModels || (typeof require !== "undefined" ? require("./astronotes-tower-models.js") : null);
  const CM = global.AstroNotesCityModels || (typeof require !== "undefined" ? require("./astronotes-city-models.js") : null);
  const TR = global.AstroNotesTerrain || (typeof require !== "undefined" ? require("./astronotes-terrain.js") : null);
  if (!A || !TR) throw new Error("astro / terrain が先に要ります");

