import './style.css';
import { buildAnatomy, spineAt, type Anatomy } from '../core/anatomy';
import { buildVolume, groupSeries, isProne, type Series } from '../core/dicom';
import { evaluatePath, needleGeometry, PATH_DEFAULTS, SHIFT_DEFAULTS, shiftScenario, skinPosition, suggestPaths, type NeedlePath, type PathOptions, type SkinPosition } from '../core/path';
import { DEMO_AXIS, DEMO_CREST, DEMO_RIB12, DEMO_TARGET, makePhantom } from '../core/phantom';
import { segmentStones, summarize, type Stone } from '../core/stones';
import { boneMesh, skinMesh } from '../core/surfaces';
import { add, mul, type Box, type Side, type Vec3, type Volume } from '../core/types';
import { toIndex, volumeMax } from '../core/volume';
import { dropped, readSlices, saveFile } from './files';
import { buildReport, type ReportData } from './report';
import { Scene3D, type Preset } from './scene';
import { SliceView, type Labels, type Mark, type Overlay, type Plane } from './slice';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const inp = (id: string) => $<HTMLInputElement>(id);
export const fmt = (v: number, d = 0) => { const s = (Math.abs(v) < 0.5 * 10 ** -d ? 0 : v).toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d }); return s.replace('-', '−'); };
const el = (tag: string, props: Record<string, any> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const COLORS = ['#ff9f43', '#4dd2ff', '#a3e05a', '#ff6b9d', '#c79bff', '#ffd166', '#5eead4', '#f97362'], OUT = '#8fa3a0';

type MarkKey = 'target' | 'axis' | 'rib12' | 'crest' | 'midline';
const MARKS: { key: MarkKey; name: string; hint: string; color: string; short: string }[] = [
  { key: 'target', name: 'Đài đích', hint: 'Bắt buộc. Đáy đài sẽ chọc vào.', color: '#ff5fbf', short: 'Đài' },
  { key: 'axis', name: 'Trục đài', hint: 'Nên có. Điểm ở cổ đài hoặc bể thận, để ưu tiên đường kim dọc trục đài.', color: '#c79bff', short: 'Trục' },
  { key: 'rib12', name: 'Đầu xương sườn 12', hint: 'Để đo vị trí trên da và phát hiện đường chọc trên sườn.', color: '#8ef0c4', short: 'Sườn 12' },
  { key: 'crest', name: 'Đỉnh mào chậu', hint: 'Để đo vị trí trên da.', color: '#8ecbff', short: 'Mào chậu' },
  { key: 'midline', name: 'Đường mỏm gai', hint: 'Phần mềm tự tìm từ cột sống. Chỉ đặt lại nếu đường chấm trắng bị lệch.', color: '#ffffff', short: 'Mỏm gai' },
];
const CHECKS = ['Đại tràng', 'Gan', 'Lách', 'Màng phổi'];

interface State {
  vol: Volume | null; anat: Anatomy | null; anatKey: string; series: Series[]; supine: boolean; side: Side; cross: Vec3; box: Box | null; stones: Stone[] | null; labels: Labels | null;
  marks: Partial<Record<MarkKey, Vec3>>; path: NeedlePath | null; paths: NeedlePath[]; skin: SkinPosition | null; wl: [number, number]; along: boolean; showOut: boolean;
}
const S: State = { vol: null, anat: null, anatKey: '', series: [], supine: true, side: 'R', cross: [0, 0, 0], box: null, stones: null, labels: null, marks: {}, path: null, paths: [], skin: null, wl: [40, 400], along: false, showOut: false };

const figs = [...document.querySelectorAll<HTMLElement>('#views figure')].sort((a, b) => +a.dataset.v! - +b.dataset.v!);
const views = figs.slice(0, 3).map((f, i) => new SliceView(f.querySelector('canvas')!, (['ax', 'sa', 'co'] as Plane[])[i]));
let scene: Scene3D | null = null;
const sideName = () => (S.side === 'R' ? 'phải' : 'trái');

// ---------- Vẽ ----------
let queued = false;
function redraw() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); }
const stoneColor = (i: number) => (S.stones![i].included ? COLORS[i % COLORS.length] : OUT);
const markList = (): Mark[] => MARKS.filter((m) => m.key !== 'midline' && S.marks[m.key]).map((m) => ({ p: S.marks[m.key]!, color: m.color, text: m.short }));
const midlineAt = (z: number) => S.marks.midline?.[0] ?? (S.anat ? spineAt(S.anat, z) : NaN);
const shiftNow = () => ({ cranial: +inp('shC').value || 0, ventral: +inp('shV').value || 0, medial: +inp('shM').value || 0 });
const needleNow = () => S.path && { entry: S.path.entry, target: S.path.target, shifted: S.supine ? shiftScenario(S.path.entry, S.path.target, S.side, shiftNow()).target : null };
const overlay = (): Overlay => ({ cross: S.cross, box: S.box, labels: S.labels, stones: S.stones ?? [], colors: (S.stones ?? []).map((_, i) => stoneColor(i)), marks: markList(), needle: needleNow(), midline: midlineAt });
function draw() {
  if (!S.vol) return;
  const o = overlay(); for (const v of views) v.draw(S.vol, o, S.wl);
  views.forEach((v, i) => {
    const cap = figs[i].querySelector('span')!, r = figs[i].querySelector<HTMLInputElement>('input')!, ax = { ax: 2, sa: 0, co: 1 }[v.plane as string];
    r.hidden = ax === undefined;
    if (ax !== undefined) { r.min = '0'; r.max = String(S.vol!.dims[ax] - 1); r.value = String(Math.round(toIndex(S.vol!, S.cross)[ax])); }
    cap.textContent = { ax: v.proneAxial ? 'Ngang, tư thế sấp' : 'Ngang, tư thế ngửa', sa: 'Đứng dọc', co: 'Đứng ngang', n1: `Dọc kim, xoay ${v.phi}°`, n2: `Dọc kim, xoay ${v.phi + 90}°` }[v.plane];
  });
}
function sync3D() { scene?.setStones((S.stones ?? []).filter((s) => s.included).map((s) => ({ mesh: s.mesh, color: stoneColor(S.stones!.indexOf(s)) }))); scene?.setPlan(needleNow(), markList()); }
function setCross(p: Vec3) { if (!S.vol) return; const m = volumeMax(S.vol); S.cross = p.map((v, k) => Math.max(S.vol!.origin[k], Math.min(m[k], v))) as Vec3; redraw(); }

// ---------- Tiến trình ----------
async function busy<T>(text: string, job: (say: (t: string, p?: number) => void) => Promise<T> | T): Promise<T> {
  const p = $('busy'), t = p.querySelector('p')!, g = p.querySelector('progress')!;
  const say = (s: string, f?: number) => { t.textContent = s; if (f === undefined) g.removeAttribute('value'); else g.value = f; };
  say(text); p.hidden = false; await new Promise((f) => setTimeout(f, 40));
  try { return await job(say); } finally { p.hidden = true; }
}
function msg(id: string, text: string, bad = false) { const e = $(id); e.textContent = text; e.classList.toggle('bad', bad); }

// ---------- 1. Phim ----------
async function take(files: File[]) {
  if (!files.length) return;
  $('volNotes').replaceChildren();
  try {
    const slices = await busy('Đang đọc file', (say) => readSlices(files, say));
    if (!slices.length) throw new Error('Không thấy ảnh CT cắt ngang (axial) trong các file đã chọn. Hãy chọn thư mục chứa ảnh DICOM của phim CT.');
    S.series = groupSeries(slices); listSeries();
    const first = S.series.find((s) => !s.problems.length);
    if (first) await open(first); else $('volNotes').replaceChildren(el('li', {}, 'Không có series nào dùng được. Xem lý do ở từng series.'));
  } catch (e) { $('volNotes').replaceChildren(el('li', {}, (e as Error).message)); }
}
function listSeries() {
  $('series').replaceChildren(...S.series.map((s) => {
    const bad = s.problems.length > 0, r = el('input', { type: 'radio', name: 'series', disabled: bad, value: s.key }) as HTMLInputElement;
    r.onchange = () => open(s);
    return el('label', { className: 'ser' + (bad ? ' bad' : '') }, r, el('span', {}, s.description, el('small', {}, `${s.slices.length} lát, ${fmt(s.spacingZ, 2)} mm${s.meta.contrast ? ', có cản quang' : ''}`), ...(bad ? [el('small', { className: 'why' }, s.problems.join(' '))] : [])));
  }));
}
async function open(s: Series) {
  for (const r of document.querySelectorAll<HTMLInputElement>('[name=series]')) r.checked = r.value === s.key;
  try { await busy('Đang dựng khối ảnh', async (say) => { S.vol = null; await start(await buildVolume(s, (p) => say('Đang dựng khối ảnh', p)), say); }); }
  catch (e) { $('volNotes').replaceChildren(el('li', {}, (e as Error).message)); }
}
async function start(vol: Volume, say: (t: string, p?: number) => void) {
  say('Đang dựng da và xương'); await new Promise((f) => setTimeout(f, 20));
  const pos = vol.meta.patientPosition;
  Object.assign(S, { vol, anat: buildAnatomy(vol), anatKey: '', supine: !isProne(pos), box: null, stones: null, labels: null, marks: {}, path: null, paths: [], skin: null, along: false, cross: mul(add(vol.origin, volumeMax(vol)), 0.5) });
  document.body.classList.add('loaded');
  for (const id of ['views', 'tools']) $(id).hidden = false; $('empty').hidden = true;
  scene ??= new Scene3D(figs[3].querySelector('canvas')!);
  scene.setBody(skinMesh(S.anat!), boneMesh(vol, S.anat!), vol.origin, volumeMax(vol));
  $('posRow').hidden = false; $<HTMLSelectElement>('pos').value = S.supine ? 'S' : 'P';
  const notes = [...vol.warnings];
  if (!/[SP]$/.test(pos)) notes.push('Phim không ghi tư thế chụp, hoặc chụp nằm nghiêng. Hãy chọn đúng tư thế ở trên.');
  if (!S.anat!.hasLung) notes.push('Không thấy phổi trong trường chụp, nên không kiểm tra được khoảng cách từ kim tới phổi.');
  $('volNotes').replaceChildren(...notes.map((n) => el('li', {}, n)));
  $('who').textContent = vol.meta.synthetic ? 'Ca mẫu mô phỏng, không phải bệnh nhân thật' : [vol.meta.patientName, vol.meta.patientId, vol.meta.studyDate.replace(/(\d{4})(\d\d)(\d\d)/, '$3/$2/$1')].filter(Boolean).join(', ');
  views.forEach((v, i) => { v.plane = (['ax', 'sa', 'co'] as Plane[])[i]; v.fit(vol); }); inp('along').checked = false;
  for (const id of ['checks'] as const) $(id).replaceChildren(...CHECKS.map((c, i) => el('label', { className: 'check' }, el('input', { type: 'checkbox', id: `chk${i}` }), `${c}: không nằm trên đường kim`)));
  position(); boxChanged(); marksChanged(); refresh();
}
function position() {
  $('badge').hidden = false; $('badge').textContent = S.supine ? 'CT nằm ngửa: vị trí và góc là ước tính' : 'CT nằm sấp';
  $('shiftBox').hidden = !S.supine; loadShift(); planChanged();
}
function loadShift() { const d = SHIFT_DEFAULTS[S.side]; inp('shC').value = String(d.cranial); inp('shV').value = String(d.ventral); inp('shM').value = String(d.medial); }

// ---------- 2. Sỏi ----------
function boxChanged() { S.stones = null; S.labels = null; inp('findStones').disabled = !S.box; $('stones').hidden = $('stoneHint').hidden = $('showOut').hidden = true; msg('stoneMsg', ''); refresh(); }
function placeBox() { const v = S.vol!, m = volumeMax(v), h: Vec3 = [45, 45, 70]; S.box = { min: S.cross.map((c, k) => Math.max(v.origin[k], c - h[k])) as Vec3, max: S.cross.map((c, k) => Math.min(m[k], c + h[k])) as Vec3 }; boxChanged(); }
function runStones() {
  const v = S.vol!;
  S.stones = segmentStones(v, S.box!, { seedHU: +inp('seedHU').value || 130, minPeak: +inp('minPeak').value || 200, minVolume: +inp('minVol').value || 5 }).slice(0, 250);
  const lo = toIndex(v, S.box!.min).map((x) => Math.max(0, Math.floor(x))) as Vec3, hi = toIndex(v, S.box!.max).map((x, k) => Math.min(v.dims[k] - 1, Math.ceil(x))), dims = hi.map((h, k) => h - lo[k] + 1) as Vec3;
  const data = new Uint8Array(dims[0] * dims[1] * dims[2]), [nx, ny] = v.dims;
  S.stones.forEach((s, i) => { for (const p of s.voxels) data[(p % nx) - lo[0] + dims[0] * ((((p / nx) | 0) % ny) - lo[1] + dims[1] * (((p / (nx * ny)) | 0) - lo[2]))] = i + 1; });
  S.labels = { lo, dims, data };
  const c = S.stones[0]?.included ? S.stones[0].centroid : null; if (c) setCross(c);
  stonesChanged();
}
function stonesChanged() {
  const list = S.stones ?? [], t = summarize(list);
  $('stones').hidden = $('stoneHint').hidden = !list.length;
  const auto = (s: Stone) => s.touchesEdge || s.nearGas, hidden = list.filter((s) => auto(s) && !s.included).length;
  if (!S.stones) msg('stoneMsg', ''); else if (!list.length) msg('stoneMsg', 'Không thấy cấu trúc nào đạt ngưỡng trong vùng khoanh. Kiểm tra vùng khoanh, hoặc hạ ngưỡng dò.', true);
  else if (t.count > 12) msg('stoneMsg', `Có tới ${t.count} viên. Vùng khoanh có thể lẫn ruột hoặc xương, hoặc phim quá nhiễu. Hãy thu hẹp vùng khoanh rồi kiểm tra từng viên trên ảnh.`, true); else msg('stoneMsg', '');
  $('showOut').hidden = !hidden; $('showOut').textContent = S.showOut ? 'Ẩn các cấu trúc đã loại' : `Hiện ${hidden} cấu trúc đã loại`;
  $('stones').querySelector('tbody')!.replaceChildren(...list.flatMap((s, i) => {
    if (auto(s) && !s.included && !S.showOut) return [];
    const c = el('input', { type: 'checkbox', checked: s.included, title: 'Tính là sỏi' }) as HTMLInputElement; c.setAttribute('aria-label', `Tính ${s.id} là sỏi`);
    c.onchange = () => { s.included = c.checked; stonesChanged(); planChanged(); };
    const tr = el('tr', { className: s.included ? '' : 'out' }, el('td', {}, c), el('td', {}, chip(stoneColor(i)), s.id), el('td', {}, fmt(s.volume)), el('td', {}, fmt(s.maxDiameter, 1)), el('td', {}, fmt(s.meanHU)));
    tr.onclick = (e) => { if (e.target !== c) setCross(s.centroid); }; if (auto(s)) tr.title = s.touchesEdge ? 'Chạm biên vùng khoanh' : 'Nằm sát khí ruột'; return [tr];
  }));
  $('stones').querySelector('tfoot')!.replaceChildren(el('tr', {}, el('td', {}), el('td', {}, `${t.count} viên`), el('td', {}, fmt(t.volume)), el('td', {}, fmt(t.largest, 1)), el('td', {})));
  refresh();
}
const chip = (c: string) => { const e = el('i', { className: 'chip' }); e.style.background = c; if (c === '#ffffff') e.style.border = '1px solid #48605c'; return e; };

// ---------- 3. Mốc ----------
function marksChanged() {
  $('marks').replaceChildren(...MARKS.map((m) => {
    const p = S.marks[m.key], set = el('button', {}, p ? 'Đặt lại' : 'Đặt') as HTMLButtonElement, del = el('button', { hidden: !p, title: 'Xóa mốc' }, 'Xóa') as HTMLButtonElement;
    set.id = `set-${m.key}`; set.onclick = () => setMark(m.key, [...S.cross]); del.onclick = () => setMark(m.key, undefined); set.setAttribute('aria-label', `Đặt ${m.name} tại con trỏ`);
    const name = el('b', {}, m.name); if (p) { name.style.cursor = 'pointer'; name.title = 'Đưa con trỏ tới mốc'; name.onclick = () => setCross(p); }
    return el('div', { className: 'mark' }, chip(m.color), el('div', {}, name, el('small', {}, p ? 'Đã đặt.' + (m.key === 'target' ? ` Thận ${sideName()}.` : '') : m.hint)), set, del);
  }));
  inp('suggest').disabled = !S.marks.target;
}
function setMark(k: MarkKey, p: Vec3 | undefined) {
  if (p) S.marks[k] = p; else delete S.marks[k];
  if (k === 'target' || k === 'midline') {
    const t = S.marks.target;
    if (t) { const mid = midlineAt(t[2]), side: Side = t[0] < (Number.isFinite(mid) ? mid : (S.vol!.origin[0] + volumeMax(S.vol!)[0]) / 2) ? 'R' : 'L'; if (side !== S.side) { S.side = side; loadShift(); } }
  }
  if (k === 'target' || k === 'axis') { S.path = null; S.paths = []; msg('pathMsg', ''); }
  marksChanged(); planChanged();
}

// ---------- 4. Đường đâm ----------
const num = (id: string, d: number) => { const v = parseFloat(inp(id).value); return Number.isFinite(v) ? v : d; };
const pathOptions = (): Partial<PathOptions> => ({ axialMin: num('axMin', 15), axialMax: num('axMax', 70), ccMax: num('ccMax', 40), minBone: num('mBone', 5), minLung: num('mLung', 15), minGas: num('mGas', 10), axisPoint: S.marks.axis });
function anatomyForPath() { // sỏi và thuốc cản quang ở đài đích không phải vật cản
  const inc = (S.stones ?? []).filter((s) => s.included), key = inc.map((s) => s.id + s.voxels.length).join() + S.marks.target!.map((v) => v.toFixed(0));
  if (key !== S.anatKey) { S.anat = buildAnatomy(S.vol!, inc.map((s) => s.voxels), S.marks.target); S.anatKey = key; }
  return S.anat!;
}
async function runSuggest() {
  await busy('Đang tìm đường đâm', () => {
    const r = suggestPaths(S.vol!, anatomyForPath(), S.marks.target!, S.side, pathOptions());
    S.paths = r.paths; S.path = r.paths[0] ?? null;
    if (r.paths.length) msg('pathMsg', '');
    else {
      const why = [[r.rejected.bone, 'vướng xương'], [r.rejected.lung, 'quá gần phổi'], [r.rejected.gas, 'quá gần khí ruột'], [r.rejected.outside, 'da nằm ngoài trường chụp'], [r.rejected.depth, `sâu quá ${PATH_DEFAULTS.maxDepth} mm`]] as [number, string][];
      msg('pathMsg', `Không có đường nào đạt giới hạn an toàn trong ${r.tested} hướng đã thử: ${why.filter((w) => w[0]).sort((a, b) => b[0] - a[0]).map((w) => `${w[0]} hướng ${w[1]}`).join(', ')}. Hãy chọn đài khác hoặc xem lại giới hạn.`, true);
    }
  });
  planChanged();
}
function manual(axial: number, cc: number) {
  const p = evaluatePath(S.vol!, anatomyForPath(), S.marks.target!, axial, cc, S.side, pathOptions());
  if (p) { S.path = p; msg('pathMsg', ''); } else msg('pathMsg', 'Hướng này đi ra ngoài trường chụp trước khi gặp da, nên không tính được điểm vào.', true);
  planChanged();
}
const WHERE = (v: number, up: string, down: string) => `${fmt(Math.abs(v))} mm ${v >= 0 ? up : down}`;
const lean = (v: number, up: string, down: string) => (Math.abs(v) < 0.5 ? '0°' : `${fmt(Math.abs(v))}° ${v > 0 ? up : down}`);
const steer = (p: { axial: number; cc: number }) => [lean(p.axial, 'vào trong', 'ra ngoài'), lean(p.cc, 'lên đầu', 'xuống chân')];
const gap = (v: number) => (v > 999 ? 'không thấy trong phim' : `${fmt(v)} mm`);

function facts(p: NeedlePath) {
  const s = S.skin, out: { skin: [string, string][]; needle: [string, string][]; alerts: { text: string; info?: boolean }[] } = { skin: [], needle: [], alerts: [] };
  if (s) {
    out.skin.push([`Cách đường mỏm gai, sang ${sideName()}`, `${fmt(s.lateral)} mm`]);
    if (s.arc !== null) out.skin.push(['Đo bằng thước dây trên da', `${fmt(s.arc)} mm`]);
    if (s.rib12) out.skin.push(['So với đầu xương sườn 12', WHERE(s.rib12.cranial, 'về phía đầu', 'về phía chân')], ['', WHERE(s.rib12.lateral, 'ra ngoài', 'vào trong')]);
    if (s.crest) out.skin.push(['So với đỉnh mào chậu', WHERE(s.crest.cranial, 'về phía đầu', 'về phía chân')], ['', WHERE(s.crest.lateral, 'ra ngoài', 'vào trong')]);
  }
  const [a, c] = steer(p), hub = S.side === 'R' ? 'phải' : 'trái';
  out.needle.push(['Góc ngang, so với phương thẳng đứng', a], ['Góc đầu–chân', c], ['Góc giữa kim và mặt bàn', `${fmt(p.fromTable)}°`], ['Độ sâu từ da đến đài', `${fmt(p.depth)} mm`]);
  if (p.axisDeviation !== undefined) out.needle.push(['Lệch so với trục đài', `${fmt(p.axisDeviation)}°`]);
  out.needle.push(['C-arm ngắm dọc kim, đầu thu xoay', lean(p.axial, `sang ${hub}`, `sang ${hub === 'phải' ? 'trái' : 'phải'}`)], ['C-arm ngắm dọc kim, đầu thu nghiêng', lean(p.cc, 'về phía chân', 'về phía đầu')]);
  out.needle.push(['Cách xương gần nhất', gap(p.clearance.bone)], ['Cách phổi gần nhất', gap(p.clearance.lung)], ['Cách khí ruột gần nhất', gap(p.clearance.gas)]);
  const o = { ...PATH_DEFAULTS, ...pathOptions() };
  if (p.violations.includes('bone')) out.alerts.push({ text: `Đường kim cách xương dưới ${fmt(o.minBone)} mm.` });
  if (p.violations.includes('lung')) out.alerts.push({ text: `Đường kim cách phổi dưới ${fmt(o.minLung)} mm: nguy cơ tổn thương màng phổi.` });
  if (p.violations.includes('gas')) out.alerts.push({ text: `Đường kim cách khí ruột dưới ${fmt(o.minGas)} mm: nguy cơ tổn thương đại tràng.` });
  if (s?.rib12 && s.rib12.cranial > 0) out.alerts.push({ text: 'Điểm vào nằm cao hơn đầu xương sườn 12. Kiểm tra màng phổi trên lát dọc kim.' });
  if (s && s.arc === null) out.alerts.push({ text: 'Da lưng nằm ngoài khung ảnh, nên không đo được khoảng cách theo mặt da.', info: true });
  if (!s?.rib12) out.alerts.push({ text: 'Chưa đặt mốc đầu xương sườn 12, nên chưa biết đường chọc trên hay dưới sườn.', info: true });
  if (!S.anat!.hasLung) out.alerts.push({ text: 'Không thấy phổi trong trường chụp: chưa kiểm tra được khoảng cách tới phổi.' });
  return out;
}
function shiftFacts(p: NeedlePath) {
  const r = shiftScenario(p.entry, p.target, S.side, shiftNow()), g = needleGeometry(p.entry, p.target, S.side), [a, c] = steer(g), [a2, c2] = steer(r.geometry);
  return { rows: [['Góc ngang', a, a2], ['Góc đầu–chân', c, c2], ['Độ sâu', `${fmt(g.depth)} mm`, `${fmt(r.geometry.depth)} mm`]], miss: r.miss };
}
const dl = (id: string, rows: [string, string][]) => $(id).replaceChildren(...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
function planChanged() {
  if (!S.vol) return;
  const p = S.path;
  S.skin = p && S.anat ? skinPosition(S.vol, S.anat, p.entry, S.side, { midlineX: S.marks.midline?.[0], rib12: S.marks.rib12, crest: S.marks.crest }) : null;
  $('plan').hidden = !p; $('alongRow').hidden = !p; if (!p && S.along) { S.along = false; inp('along').checked = false; planes(); }
  $('phiRow').hidden = !S.along;
  $('paths').replaceChildren(...S.paths.map((q, i) => {
    const [a, c] = steer(q), b = el('button', { className: 'path' + (p === q ? ' on' : '') }, `Đường ${i + 1}: ${a}, ${c}`, el('small', {}, `Sâu ${fmt(q.depth)} mm. Cách xương ${gap(q.clearance.bone)}${q.clearance.lung < 1000 ? `, phổi ${gap(q.clearance.lung)}` : ''}${q.clearance.gas < 1000 ? `, khí ruột ${gap(q.clearance.gas)}` : ''}${q.axisDeviation !== undefined ? `. Lệch trục đài ${fmt(q.axisDeviation)}°` : ''}`));
    b.onclick = () => { S.path = q; planChanged(); }; return b;
  }));
  if (p) {
    for (const [k, r] of [['Ax', p.axial], ['Cc', p.cc]] as const) { if (document.activeElement !== inp('r' + k)) inp('r' + k).value = String(r); $('o' + k).textContent = `${fmt(r, 1)}°`; }
    const f = facts(p); dl('skin', f.skin); dl('needle', f.needle); $('alerts').replaceChildren(...f.alerts.map((x) => el('li', { className: x.info ? 'info' : '' }, x.text)));
    const s = shiftFacts(p); $('shift').querySelector('tbody')!.replaceChildren(...s.rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c)))));
    msg('miss', `Nếu giữ nguyên góc theo phim, mũi kim sẽ cách đài ${fmt(s.miss)} mm.`, s.miss > 5);
  }
  sync3D(); refresh();
}
function planes() { views[1].plane = S.along ? 'n1' : 'sa'; views[2].plane = S.along ? 'n2' : 'co'; if (S.vol) { views[1].fit(S.vol); views[2].fit(S.vol); } $('phiRow').hidden = !S.along; redraw(); }

// ---------- Trạng thái chung ----------
function refresh() {
  const on = !!S.vol; for (const id of ['s2', 's3', 's4', 's5']) $(id).classList.toggle('off', !on);
  const t = S.stones && summarize(S.stones), p = S.path, cells: [string, string, string, string?][] = [];
  if (t) cells.push(['Số sỏi', fmt(t.count), 'viên'], ['Tổng thể tích', fmt(t.volume), 'mm³'], ['Viên lớn nhất', fmt(t.largest, 1), 'mm']);
  if (p) { const [a, c] = steer(p); cells.push(['Góc ngang', a.split(' ')[0], a.split(' ').slice(1).join(' '), 'n'], ['Góc đầu–chân', c.split(' ')[0], c.split(' ').slice(1).join(' '), 'n'], ['Độ sâu', fmt(p.depth), 'mm', 'n']); if (S.skin) cells.push(['Cách mỏm gai', fmt(S.skin.lateral), `mm, sang ${sideName()}`, 'n']); }
  $('strip').hidden = !cells.length; $('strip').replaceChildren(...cells.map(([k, v, u, n]) => el('div', { className: n ?? '' }, el('span', {}, k), el('b', {}, v + ' ', el('small', {}, u)))));
  inp('pdf').disabled = !S.stones && !S.path; redraw();
}
async function exportPdf() {
  const v = S.vol!, p = S.path; msg('pdfMsg', '');
  try {
    const blob = await busy('Đang tạo báo cáo', async () => {
      const shot = (planes: Plane[], cross: Vec3, wl: [number, number]) => planes.map((pl) => {
        const c = document.createElement('canvas'); c.style.cssText = 'position:fixed;left:-3000px;top:0;width:480px;height:400px'; document.body.append(c);
        const w = new SliceView(c, pl); w.phi = views[1].phi; w.fit(v); if (!pl.startsWith('n')) w.mmPerPx *= 0.98; w.draw(v, { ...overlay(), cross, box: null }, wl); const u = c.toDataURL('image/jpeg', 0.88); c.remove(); return u;
      });
      const images: ReportData['images'] = [];
      scene!.view('back', S.side); images.push({ title: 'Nhìn từ lưng, nằm sấp', data: scene!.snapshot(960, 800) });
      images.push({ title: p ? 'Lát ngang qua đài đích, nằm sấp' : 'Lát ngang, nằm sấp', data: shot(['ax'], p?.target ?? S.cross, [40, 400])[0] });
      if (p) { const n = shot(['n1', 'n2'], p.target, [40, 400]); images.push({ title: `Dọc kim, xoay ${views[1].phi}°`, data: n[0] }, { title: `Dọc kim, xoay ${views[1].phi + 90}°`, data: n[1] }); }
      const f = p && facts(p), s = p && S.supine ? shiftFacts(p) : null;
      return buildReport({
        meta: v.meta, anonymous: inp('anon').checked, supine: S.supine, side: p || S.marks.target ? sideName() : null, spacing: v.spacing, note: $<HTMLTextAreaElement>('note').value.trim(),
        stones: S.stones && S.stones.filter((x) => x.included).map((x) => [x.id, fmt(x.volume), fmt(x.maxDiameter, 1), fmt(x.meanHU), fmt(x.threshold)]), total: S.stones && (() => { const t = summarize(S.stones!); return [`${t.count} viên`, fmt(t.volume), fmt(t.largest, 1)]; })(),
        excluded: (() => { const o = (S.stones ?? []).filter((x) => !x.included), e = o.filter((x) => x.touchesEdge).length, g = o.filter((x) => !x.touchesEdge && x.nearGas).length, m = o.length - e - g; return o.length ? `Không tính ${o.length} cấu trúc: ${[e && `${e} chạm biên vùng khoanh`, g && `${g} nằm sát khí ruột`, m && `${m} do người dùng bỏ chọn`].filter(Boolean).join(', ')}.` : undefined; })(),
        plan: f && { skin: f.skin, needle: f.needle, alerts: f.alerts.map((x) => x.text), checks: CHECKS.map((c, i) => [c, inp(`chk${i}`).checked]) }, shift: s && { ...s, values: shiftNow() }, images,
      });
    });
    const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const r = await saveFile(blob, `ke-hoach-PCNL-${inp('anon').checked || !v.meta.patientId ? 'an-danh' : v.meta.patientId.replace(/[^\w-]+/g, '_')}-${stamp}.pdf`);
    msg('pdfMsg', r === 'saved' ? 'Đã xuất báo cáo.' : 'Chưa lưu báo cáo.');
  } catch (e) { msg('pdfMsg', (e as Error).message, true); }
}
async function demo() {
  await busy('Đang dựng ca mẫu mô phỏng', async (say) => {
    S.series = []; $('series').replaceChildren(); S.vol = null; await start(makePhantom(), say);
    S.cross = [-60, 25, 0]; S.box = { min: [-108, -14, -66], max: [-28, 60, 58] }; boxChanged(); runStones();
    for (const [k, p] of [['target', DEMO_TARGET], ['axis', DEMO_AXIS], ['rib12', DEMO_RIB12], ['crest', DEMO_CREST]] as const) setMark(k, [...p]);
  });
  await runSuggest(); setCross(DEMO_TARGET);
}

// ---------- Sự kiện ----------
{
  $('pickDir').onclick = () => inp('fDir').click(); $('pickFile').onclick = () => inp('fFile').click();
  for (const id of ['fDir', 'fFile']) inp(id).onchange = async () => { const f = [...inp(id).files!]; inp(id).value = ''; await take(f); };
  const drop = $('drop');
  addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); }); addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
  addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer) await take(await dropped(e.dataTransfer)); });
  $('demo').onclick = demo;
  $<HTMLSelectElement>('pos').onchange = (e) => { S.supine = (e.target as HTMLSelectElement).value === 'S'; position(); };
  $('setBox').onclick = placeBox;
  $('findStones').onclick = async () => { await busy('Đang tìm sỏi', runStones); if (S.path) planChanged(); else sync3D(); };
  $('showOut').onclick = () => { S.showOut = !S.showOut; stonesChanged(); };
  $('suggest').onclick = runSuggest;
  for (const k of ['Ax', 'Cc']) inp('r' + k).oninput = () => manual(+inp('rAx').value, +inp('rCc').value);
  $('entryHere').onclick = () => { const g = needleGeometry(S.cross, S.marks.target!, S.side); if (g.depth < 15) return msg('pathMsg', 'Con trỏ đang ở sát đài đích. Hãy đưa con trỏ ra mặt da.', true); manual(g.axial, g.cc); };
  for (const id of ['shC', 'shV', 'shM']) inp(id).oninput = planChanged;
  $('pdf').onclick = exportPdf;
  for (const b of document.querySelectorAll<HTMLElement>('#wl button')) b.onclick = () => { S.wl = b.dataset.wl!.split(',').map(Number) as [number, number]; for (const x of document.querySelectorAll('#wl button')) x.classList.toggle('on', x === b); redraw(); };
  inp('prone').onchange = () => { views[0].proneAxial = inp('prone').checked; redraw(); };
  inp('along').onchange = () => { S.along = inp('along').checked; planes(); };
  inp('phi').oninput = () => { views[1].phi = views[2].phi = +inp('phi').value; redraw(); };
  $('fit').onclick = () => { if (S.vol) for (const v of views) v.fit(S.vol); scene?.view('back', S.side); redraw(); };
  for (const b of document.querySelectorAll<HTMLElement>('#cams button')) b.onclick = () => scene?.view(b.dataset.c as Preset, S.side);
  inp('skinO').oninput = () => scene?.setSkin(+inp('skinO').value);
  for (const f of figs) f.querySelector<HTMLElement>('.big')!.onclick = () => { const one = $('views').classList.toggle('one'); f.classList.toggle('max', one); if (!one) for (const x of figs) x.classList.remove('max'); requestAnimationFrame(() => { redraw(); scene?.render(); }); };
  new ResizeObserver(redraw).observe($('views'));

  views.forEach((v, i) => {
    const c = v.canvas, step = (n: number) => { if (!S.vol) return; const d = v.frame.n, k = d.findIndex((x) => Math.abs(x) > 0.99), s = k < 0 ? 1 : S.vol.spacing[k]; setCross(add(S.cross, mul(d, n * s * (k < 0 ? 1 : Math.sign(d[k]))))); };
    figs[i].querySelector<HTMLInputElement>('input')!.oninput = (e) => { const k = ({ ax: 2, sa: 0, co: 1 } as Record<string, number>)[v.plane], p = [...S.cross] as Vec3; p[k] = S.vol!.origin[k] + +(e.target as HTMLInputElement).value * S.vol!.spacing[k]; setCross(p); };
    const zoom = (f: number) => { v.mmPerPx = Math.max(0.08, Math.min(3, v.mmPerPx * f)); redraw(); };
    let acc = 0;
    c.addEventListener('wheel', (e) => { e.preventDefault(); if (e.ctrlKey || e.metaKey) return zoom(Math.exp(e.deltaY * 0.004)); acc += e.deltaY; const n = Math.trunc(acc / 30); if (n) { acc -= n * 30; step(-Math.max(-5, Math.min(5, n))); } }, { passive: false });
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('keydown', (e) => { const n = { ArrowUp: 1, PageUp: 5, ArrowDown: -1, PageDown: -5 }[e.key]; if (n) { e.preventDefault(); step(n); } else if (e.key === '+' || e.key === '=') zoom(0.85); else if (e.key === '-') zoom(1.18); });
    const pts = new Map<number, [number, number]>(); let mode: 'cross' | 'pan' | 'wl' | 'edge' | '' = '', edges: { axis: number; end: 'min' | 'max' }[] = [], last: [number, number] = [0, 0], spread = 0;
    const at = (e: PointerEvent): [number, number] => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('pointerdown', (e) => {
      const p = at(e); pts.set(e.pointerId, p); c.setPointerCapture(e.pointerId); last = p;
      if (pts.size === 2) { mode = 'pan'; const [a, b] = [...pts.values()]; spread = Math.hypot(a[0] - b[0], a[1] - b[1]); last = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; return; }
      edges = S.box && e.button === 0 && !e.shiftKey ? v.hitEdge(S.box, ...p) : [];
      mode = e.button === 2 ? 'wl' : e.button === 1 || e.shiftKey ? 'pan' : edges.length ? 'edge' : 'cross';
      if (mode === 'cross') setCross(v.toWorldPoint(...p));
    });
    c.addEventListener('pointermove', (e) => {
      const p = at(e);
      if (!pts.has(e.pointerId)) { const h = S.box ? v.hitEdge(S.box, ...p) : []; c.style.cursor = h.length === 2 ? 'move' : h.length ? (Math.abs([v.frame.u, v.frame.v][0][h[0].axis]) > 0.5 ? 'ew-resize' : 'ns-resize') : ''; return; }
      pts.set(e.pointerId, p); let q = p;
      if (pts.size === 2) { const [a, b] = [...pts.values()], s = Math.hypot(a[0] - b[0], a[1] - b[1]); if (spread && s) zoom(spread / s); spread = s; q = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
      const dx = q[0] - last[0], dy = q[1] - last[1]; last = q;
      if (mode === 'cross') setCross(v.toWorldPoint(...p));
      else if (mode === 'pan') { v.pan[0] -= dx * v.mmPerPx; v.pan[1] -= dy * v.mmPerPx; redraw(); }
      else if (mode === 'wl') { S.wl = [S.wl[0] + dy * 2, Math.max(20, S.wl[1] + dx * 4)]; for (const x of document.querySelectorAll('#wl button')) x.classList.remove('on'); redraw(); }
      else if (mode === 'edge' && S.box) { const w = v.toWorldPoint(...p), m = volumeMax(S.vol!); for (const { axis: k, end } of edges) S.box[end][k] = end === 'min' ? Math.max(S.vol!.origin[k], Math.min(w[k], S.box.max[k] - 15)) : Math.min(m[k], Math.max(w[k], S.box.min[k] + 15)); if (S.stones) { boxChanged(); sync3D(); msg('stoneMsg', 'Vùng khoanh đã đổi. Bấm Tìm sỏi để đo lại.'); } redraw(); }
    });
    const end = (e: PointerEvent) => { pts.delete(e.pointerId); mode = ''; spread = 0; }; c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  });
}
