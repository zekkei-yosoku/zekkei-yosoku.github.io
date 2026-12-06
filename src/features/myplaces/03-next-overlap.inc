// ---------------------------------------------------------------- 次に重なる日（見えた組だけ）
// 重なりの判定は構図と同じ条件にする。構図で選んでいる目標なら、その部位（建物全体を含む）と縁。
// ほかの目標は構図の既定と同じ（塔・建物は建物全体、山は山頂）
function matchOpts(t) {
  return {partId:t&&aimIsMountain(t)?null:'__whole',limb:'center',matchMode:'overlap'};
}
const cache = new Map();
let queue = Promise.resolve();
const sideName = (body, side) => !AstroNotesBodies.definition(body)?.limbs ? (side === 'set' ? '沈む側' : '昇る側')
  : body === 'moon' ? (side === 'set' ? '月の入' : '月の出') : (side === 'set' ? '日の入' : '日の出');
function dayText(at) {
  const y = new Date(at + 9 * 3600000).getUTCFullYear(), now = new Date(Date.now() + 9 * 3600000).getUTCFullYear();
  return `${y === now ? '' : y + '/'}${S.Cal.monthDay(at)}(${S.Cal.weekday(at)})`;
}
// Reuse the app's original Moon portrait at this candidate's time and coordinates.
function appendCandidateMoon(host, body, at, point, {showPercent = true} = {}) {
  if (body !== 'moon') return;
  const phase = document.createElement('span'); phase.className = 'record-candidate-moon';
  try {
    const moon = AstroNotesAstro.moon(at, {latitude:point.latitude, longitude:point.longitude, elevation:0});
    if (!Number.isFinite(moon.illuminatedFraction)) return;
    phase.innerHTML = AstroNotesCalendarMoon.markup(moon);
    const percent = Math.round(moon.illuminatedFraction * 100) + '%';
    const label = AstroNotesMoon.phaseOf(moon).name + '、輝面 ' + percent;
    if (showPercent) phase.append(document.createTextNode(' ' + percent));
    else { phase.setAttribute('role','img');phase.title=label; }
    phase.setAttribute('aria-label', label);
    host.append(phase);
  } catch { /* Keep the candidate usable without inventing a phase. */ }
}
// 1組につき次の1回。400日で無ければ「重なりません」（既存の言い切りと同じ根拠）
function nextFor(place, target, body, { partId = null, limb = 'center', matchMode = 'overlap' } = {}) {
  const from = aimSavedFrom(AstroNotesShooting.savedObserver(place));
  if (!from || !target) return Promise.resolve(null);
  const top = (AstroNotesAlign.partOf(target, partId) || {}).m;
  const initialAir = AstroNotesAtmosphere.dataKey();
  const k = JSON.stringify([from.latitude, from.longitude, from.groundManualM, aimObserverEye(from), target.id, target.latitude, target.longitude, top, body, partId, limb, matchMode, S.Cal.startOfDay(Date.now()), initialAir]);
  const hit = cache.get(k);
  if (hit && (!hit.until || Date.now() < hit.until)) return hit.promise;
  const entry = { until: 0, promise: null };
  entry.promise = queue = queue.catch(() => {}).then(async () => {
    await AstroNotesBodies.ensure(body);
    const ground = from.groundManualM ?? await aimElevation(from.latitude, from.longitude);
    const obs = aimObserverAt(from, ground);
    let air, rows;
    do {
      air = AstroNotesAtmosphere.dataKey();
      rows = await aimBuildingDays(obs, target, body, partId, null, { from: Date.now(), days: 400, limit: 1, limb, matchMode, isCurrent: () => air === AstroNotesAtmosphere.dataKey() });
    } while (air !== AstroNotesAtmosphere.dataKey());
    if (air !== initialAir && cache.get(k) === entry) cache.delete(k);
    const row = rows[0] || null;
    entry.until = row ? row.at : S.Cal.startOfDay(Date.now()) + DAY;
    return row;
  });
  entry.promise.catch(() => cache.delete(k));
  cache.set(k, entry);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return entry.promise;
}

