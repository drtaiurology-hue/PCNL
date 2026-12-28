import './style.css';
import { initPacs } from './pacs';
import { buildAnatomy, spineAt, type Anatomy } from '../core/anatomy';
import { carmAngles, FLAT, tableAngles, type Posture } from '../core/carm';
import { buildVolume, groupSeries, isProne, type Series } from '../core/dicom';
import { marchingCubes } from '../core/mesh';
import { CONTRAST_HU, findLandmarks, kidneyHU, kidneyRegion, L, organAt, ORGANS, organIndex, organVolume, ribLevel, segmentOrgans, sinusCentre, type Found, type Organ, type OrganMap, type RibLevel } from '../core/organs';
import { evaluatePath, HAZARDS, MAP_RANGE, needleGeometry, PATH_DEFAULTS, SHIFT_CTC, SHIFT_DEFAULTS, shiftScenario, SUPINE_ERROR, skinPosition, suggestPaths, type AngleMap, type NeedlePath, type PathOptions, type Reason, type SkinPosition } from '../core/path';
import { DEMO_AXIS, DEMO_TARGET, makePhantom, phantomOrgans } from '../core/phantom';
import { stoneScore, type Calyces, type Obstruction } from '../core/score';
import { kidneyStones, segmentStones, summarize, type Stone } from '../core/stones';
import { boneMesh, skinMesh } from '../core/surfaces';
import { add, len, mul, sub, unit, type Box, type Side, type Vec3, type Volume } from '../core/types';
import { sample, toIndex, volumeMax } from '../core/volume';
import { hasModel, loadInfer } from './ai';
import { AngleMapView, REASON } from './anglemap';
import { Fluoro } from './drr';
import { meshesStl, parsePlan, stonesCsv, type PlanFile } from './export';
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
/** Màu trên lát cắt và 3D; cơ quan không có ở đây thì không vẽ. */
const ORGAN_STYLE: Partial<Record<Organ, [string, string, number]>> = {
  kidney_right: ['Thận phải', '#e8776d', 0.32], kidney_left: ['Thận trái', '#e8776d', 0.32], liver: ['Gan', '#b0644f', 0.16], spleen: ['Lách', '#a583d6', 0.3], colon: ['Đại tràng', '#d3a25a', 0.3], small_bowel: ['Ruột non, tá tràng', '#b9a878', 0], stomach: ['Dạ dày', '#8fb38a', 0], gallbladder: ['Túi mật', '#62b36a', 0.4], pancreas: ['Tụy', '#d8c36a', 0], lung_right: ['Phổi phải', '#6db4e0', 0.13], lung_left: ['Phổi trái', '#6db4e0', 0.13], vessels: ['Mạch máu lớn', '#e0556a', 0.35],
};
const ORGAN_NAME: Partial<Record<Organ, string>> = { rib12_right: 'xương sườn 12 phải', rib12_left: 'xương sườn 12 trái', rib11_right: 'xương sườn 11 phải', rib11_left: 'xương sườn 11 trái', ribs: 'xương sườn', hip_right: 'xương chậu phải', hip_left: 'xương chậu trái', lumbar: 'cột sống thắt lưng', spine: 'cột sống', bladder: 'bàng quang', psoas: 'cơ thắt lưng chậu', back_muscle: 'cơ lưng' };

interface State {
  vol: Volume | null; anat: Anatomy | null; anatKey: string; series: Series[]; supine: boolean; side: Side; cross: Vec3; box: Box | null; stones: Stone[] | null; labels: Labels | null;
  organs: OrganMap | null; found: Found | null; auto: Set<MarkKey>; posture: Posture; ruler: [Vec3, Vec3] | null; tool: 'cross' | 'ruler'; carm: boolean; map: AngleMap | null; mapKey: string; byHand: boolean;
  marks: Partial<Record<MarkKey, Vec3>>; path: NeedlePath | null; paths: NeedlePath[]; skin: SkinPosition | null; wl: [number, number]; along: boolean; showOut: boolean;
}
const S: State = { vol: null, anat: null, anatKey: '', series: [], supine: true, side: 'R', cross: [0, 0, 0], box: null, stones: null, labels: null, organs: null, found: null, auto: new Set(), posture: { ...FLAT }, ruler: null, tool: 'cross', carm: false, map: null, mapKey: '', byHand: false, marks: {}, path: null, paths: [], skin: null, wl: [40, 400], along: false, showOut: false };

const figs = [...document.querySelectorAll<HTMLElement>('#views figure')].sort((a, b) => +a.dataset.v! - +b.dataset.v!);
const fluoro = new Fluoro($<HTMLCanvasElement>('carm')), angleMap = new AngleMapView($<HTMLCanvasElement>('map'), $('mapTip'));
const views = figs.slice(0, 3).map((f, i) => new SliceView(f.querySelector('canvas')!, (['ax', 'sa', 'co'] as Plane[])[i]));
let scene: Scene3D | null = null;
const sideName = (s: Side = S.side) => (s === 'R' ? 'phải' : 'trái');
const organTint = [null, ...ORGANS.map((o) => { const c = ORGAN_STYLE[o]?.[1]; return c ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : null; })];

// ---------- Vẽ ----------
let queued = false;
function redraw() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); }
const stoneColor = (i: number) => (S.stones![i].included ? COLORS[i % COLORS.length] : OUT);
const markList = (): Mark[] => MARKS.filter((m) => m.key !== 'midline' && S.marks[m.key]).map((m) => ({ p: S.marks[m.key]!, color: m.color, text: m.short }));
const midlineAt = (z: number) => { const f = S.marks.midline?.[0] ?? S.found?.midline?.(z); return f !== undefined && Number.isFinite(f) ? f : S.anat ? spineAt(S.anat, z) : NaN; };
const shiftNow = () => ({ cranial: +inp('shC').value || 0, ventral: +inp('shV').value || 0, medial: +inp('shM').value || 0 });
const needleNow = () => S.path && { entry: S.path.entry, target: S.path.target, shifted: S.supine ? shiftScenario(S.path.entry, S.path.target, S.side, shiftNow()).target : null };
const overlay = (): Overlay => ({ cross: S.cross, box: S.box, labels: S.labels, stones: S.stones ?? [], colors: (S.stones ?? []).map((_, i) => stoneColor(i)), marks: markList(), needle: needleNow(), midline: midlineAt, ruler: S.ruler, organs: S.organs && inp('organs').checked ? { map: S.organs, colors: organTint } : null });
function draw() {
  if (!S.vol) return;
  const o = overlay(); for (const v of views) { v.slab = v.plane.startsWith('n') ? 0 : +inp('slab').value; v.draw(S.vol, o, S.wl); }
  if (S.carm) drawCarm();
  const l = S.organs && organAt(S.organs, S.cross), name = l ? ORGAN_STYLE[ORGANS[l - 1]]?.[0].toLowerCase() ?? ORGAN_NAME[ORGANS[l - 1]] : '';
  $('hu').textContent = `Tại con trỏ: ${fmt(sample(S.vol, ...S.cross))} HU${name ? `, ${name}` : ''}`;
  views.forEach((v, i) => {
    const cap = figs[i].querySelector('span')!, r = figs[i].querySelector<HTMLInputElement>('input')!, ax = { ax: 2, sa: 0, co: 1 }[v.plane as string];
    r.hidden = ax === undefined;
    if (ax !== undefined) { r.min = '0'; r.max = String(S.vol!.dims[ax] - 1); r.value = String(Math.round(toIndex(S.vol!, S.cross)[ax])); }
    cap.textContent = { ax: v.proneAxial ? 'Ngang, tư thế sấp' : 'Ngang, tư thế ngửa', sa: 'Đứng dọc', co: 'Đứng ngang', n1: `Dọc kim, xoay ${v.phi}°`, n2: `Dọc kim, xoay ${v.phi + 90}°` }[v.plane];
  });
}
function drawCarm(caption = true) {
  if (!S.vol) return; const p = S.path, a = fluoro.orbital, b = fluoro.tilt;
  if (!fluoro.ready && S.anat && !fluoro.failed) { const g = S.anat.grid, d = g.dims, m = S.anat.body; fluoro.setVolume(S.vol, (q) => { const x = Math.round((q[0] - g.origin[0]) / g.spacing[0]), y = Math.round((q[1] - g.origin[1]) / g.spacing[1]), z = Math.round((q[2] - g.origin[2]) / g.spacing[2]); return x >= 0 && y >= 0 && z >= 0 && x < d[0] && y < d[1] && z < d[2] && !!m[(z * d[1] + y) * d[0] + x]; }); fluoroStones(); }
  fluoro.draw({ iso: S.marks.target ?? S.cross, side: S.side, posture: S.posture, needle: p && { entry: p.entry, target: p.target }, marks: markList().filter((m) => m.text !== 'Trục'), stones: true, caption: !caption ? '' : `Xoay ${lean(a, `sang ${sideName()}`, `sang ${sideName(S.side === 'R' ? 'L' : 'R')}`)}\nNghiêng ${lean(b, 'về chân', 'về đầu')}` });
}
const fluoroStones = () => { if (S.vol && fluoro.ready) fluoro.setStones(S.vol, (S.stones ?? []).filter((s) => s.included).map((s) => s.voxels)); };
function aim(kind: string) {
  const p = S.path, eye = p ? eyeAngles(p) : null;
  if (kind === 'inv') fluoro.inverted = !fluoro.inverted; else if (kind === 'ap' || !eye) fluoro.orbital = fluoro.tilt = 0; else { fluoro.orbital = eye.orbital - (kind === 'depth' ? 30 : 0); fluoro.tilt = eye.tilt; }
  redraw();
}
function carmMode(on: boolean) {
  S.carm = on; figs[3].querySelector('canvas')!.hidden = on; $('carm').hidden = !on; $('shots').hidden = !on; $('cams').hidden = on; figs[3].querySelector<HTMLElement>('.skin')!.hidden = on;
  for (const b of document.querySelectorAll<HTMLElement>('#mode3 button')) b.classList.toggle('on', (b.dataset.m === 'carm') === on); requestAnimationFrame(() => { redraw(); scene?.render(); });
}
function sync3D() { fluoroStones(); scene?.setStones((S.stones ?? []).filter((s) => s.included).map((s) => ({ mesh: s.mesh, color: stoneColor(S.stones!.indexOf(s)) }))); scene?.setPlan(needleNow(), markList()); }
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
  fluoro.clear();
  Object.assign(S, { organs: null, found: null, auto: new Set(), posture: { ...FLAT }, ruler: null, map: null, mapKey: '', byHand: false, vol, anat: buildAnatomy(vol), anatKey: '', supine: !isProne(pos), box: null, stones: null, labels: null, marks: {}, path: null, paths: [], skin: null, along: false, cross: mul(add(vol.origin, volumeMax(vol)), 0.5) });
  document.body.classList.add('loaded');
  for (const id of ['views', 'tools']) $(id).hidden = false; $('empty').hidden = true;
  scene ??= new Scene3D(figs[3].querySelector('canvas')!);
  scene.setBody(skinMesh(S.anat!), boneMesh(vol, S.anat!), vol.origin, volumeMax(vol)); scene.setOrgans([]); inp('roll').value = inp('pitch').value = '0'; $('orgRow').hidden = $('autoStones').hidden = true;
  $<HTMLDetailsElement>('manual').open = !hasModel(); msg('aiMsg', ''); $('aiBar').hidden = true;
  $('posRow').hidden = false; $<HTMLSelectElement>('pos').value = S.supine ? 'S' : 'P';
  const notes = [...vol.warnings];
  if (!/[SP]$/.test(pos)) notes.push('Phim không ghi tư thế chụp, hoặc chụp nằm nghiêng. Hãy chọn đúng tư thế ở trên.');
  if (!S.anat!.hasLung) notes.push('Không thấy phổi trong trường chụp, nên không kiểm tra được khoảng cách từ kim tới phổi.');
  $('volNotes').replaceChildren(...notes.map((n) => el('li', {}, n)));
  $('who').textContent = vol.meta.synthetic ? 'Ca mẫu mô phỏng, không phải bệnh nhân thật' : [vol.meta.patientName, vol.meta.patientId, vol.meta.studyDate.replace(/(\d{4})(\d\d)(\d\d)/, '$3/$2/$1')].filter(Boolean).join(', ');
  views.forEach((v, i) => { v.plane = (['ax', 'sa', 'co'] as Plane[])[i]; v.fit(vol); }); inp('along').checked = false;
  for (const id of ['checks'] as const) $(id).replaceChildren(...CHECKS.map((c, i) => el('label', { className: 'check' }, el('input', { type: 'checkbox', id: `chk${i}` }), `${c}: không nằm trên đường kim`)));
  position(); boxChanged(); marksChanged(); refresh(); carmMode(S.carm);
  aiJob = recognise(vol);
}
let aiJob: Promise<void> = Promise.resolve();
function position() {
  $('badge').hidden = false; $('badge').textContent = S.supine ? 'CT nằm ngửa: vị trí và góc là ước tính' : 'CT nằm sấp';
  $('shiftBox').hidden = !S.supine; loadShift(); planChanged();
}
function loadShift() { const d = ($<HTMLSelectElement>('shSrc').value === 'ctc' ? SHIFT_CTC : SHIFT_DEFAULTS)[S.side]; inp('shC').value = String(d.cranial); inp('shV').value = String(d.ventral); inp('shM').value = String(d.medial); }

// ---------- Nhận diện cơ quan ----------
/** Thận nhỏ hơn mức này (ml) thì nhắc kiểm tra lại vùng nhận diện. */
const SMALL_KIDNEY = 70;
async function recognise(vol: Volume) {
  if (!hasModel() && !vol.meta.synthetic) return;
  const bar = $<HTMLProgressElement>('aiBar'); bar.hidden = false; bar.removeAttribute('value');
  msg('aiMsg', 'Đang nhận diện thận, ruột, gan, lách, phổi và xương sườn, thường mất khoảng nửa phút. Bạn vẫn xem ảnh được.');
  try {
    const run = vol.meta.synthetic ? null : await loadInfer(), infer: typeof run = run && ((img, n) => { if (S.vol !== vol) throw new Error('Đã đổi phim'); return run(img, n); }); if (S.vol !== vol) return;
    const map = !infer ? phantomOrgans(vol) : await segmentOrgans(vol, S.anat!, infer, (p) => { if (S.vol === vol) bar.value = p; }); if (S.vol !== vol) return;
    await new Promise((f) => setTimeout(f, 30));
    S.organs = map; S.found = findLandmarks(map); S.anatKey = ''; S.anat = buildAnatomy(vol, [], undefined, map); organMeshes(map); $('orgRow').hidden = $('autoStones').hidden = false; bar.hidden = true;
    const k = (['R', 'L'] as Side[]).map((s) => [s, kidneyRegion(map, s)] as const).filter((x) => x[1]);
    if (!S.box && !S.byHand) runAuto(); else { msg('aiMsg', 'Đã nhận diện cơ quan. Danh sách sỏi vẫn theo vùng bạn khoanh tay.'); }
    if (!k.length) { msg('aiMsg', 'Không nhận ra được thận nào trong phim. Hãy khoanh tay bên dưới.', true); $<HTMLDetailsElement>('manual').open = true; $('autoStones').hidden = true; }
    const notes: string[] = [], x = (o: Organ) => { let n = 0, t = 0; const w = map.dims[0]; for (let i = 0; i < map.labels.length; i++) if (map.labels[i] === L[o]) { n++; t += map.origin[0] + (i % w) * 3; } return n > 2000 ? t / n : NaN; };
    const mid = midlineAt(S.cross[2]); if (x('liver') > mid + 15 || x('spleen') < mid - 15) notes.push('Gan nằm bên trái hoặc lách nằm bên phải trong phim. Có thể phim bị lật trái–phải, hoặc người bệnh có đảo ngược phủ tạng. Phải đối chiếu bên có sỏi với hồ sơ.');
    const hu = kidneyHU(vol, map); if (hu > CONTRAST_HU) notes.push(`Vùng nhận là thận có đậm độ ${fmt(hu)} HU, cao hơn nhu mô thận khi không tiêm thuốc (dưới ${CONTRAST_HU} HU). Phim đã ngấm thuốc cản quang, hoặc phần mềm nhận nhầm đoạn ruột chứa thuốc. Số sỏi và thể tích không tin được: hãy dùng thì không cản quang và kiểm tra vùng tô màu thận.`);
    if (k.length) for (const s of ['R', 'L'] as Side[]) { const ml = organVolume(map, s === 'R' ? 'kidney_right' : 'kidney_left'); if (ml < SMALL_KIDNEY) notes.push(k.some((x) => x[0] === s) ? `Thận ${sideName(s)} chỉ nhận ra ${fmt(ml)} ml: thận teo, hoặc phần mềm nhận thiếu. Kiểm tra vùng tô màu, nếu thiếu thì khoanh tay.` : `Không nhận ra thận ${sideName(s)}, nên chưa tìm sỏi ở bên này. Nếu bên này có thận, hãy khoanh tay.`); }
    $('volNotes').append(...notes.map((n) => el('li', {}, n)));
    autoMarks(); marksChanged(); await replan();
  } catch (e) { if (S.vol !== vol) return; bar.hidden = true; $<HTMLDetailsElement>('manual').open = true; msg('aiMsg', `Không chạy được phần nhận diện cơ quan (${(e as Error).message}). Hãy khoanh tay bên dưới; khi đó phần mềm chỉ tránh xương, phổi và ruột có hơi.`, true); refresh(); }
}
function organMeshes(m: OrganMap) {
  const [nx, ny, nz] = m.dims, d: Vec3 = [nx + 2, ny + 2, nz + 2], list = [];
  for (const o of ORGANS) {
    const st = ORGAN_STYLE[o]; if (!st || !st[2]) continue; const f = new Float32Array(d[0] * d[1] * d[2]), id = L[o]; let n = 0;
    for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) if (m.labels[i] === id) { n++; f[((z + 1) * d[1] + y + 1) * d[0] + x + 1] = 1; } if (n < 60) continue;
    for (const s of [1, d[0], d[0] * d[1]]) { let a = 0; for (let i = s; i < f.length - s; i++) { const v = f[i]; f[i] = (a + 2 * v + f[i + s]) / 4; a = v; } } // làm mượt bậc thang của lưới 3 mm
    list.push({ mesh: marchingCubes(f, d, m.spacing, m.origin.map((v) => v - 3) as Vec3, 0.5), color: st[1], opacity: st[2] });
  }
  scene?.setOrgans(list); scene?.showOrgans(inp('organs').checked);
}
/** Điền các mốc tự nhận ra vào chỗ người dùng chưa đặt. */
function autoMarks() {
  if (!S.found || !S.organs) return;
  for (const k of ['rib12', 'crest', 'axis'] as const) { if (S.marks[k] && !S.auto.has(k)) continue; const p = k === 'axis' ? (S.marks.target ? sinusCentre(S.organs, S.side, S.marks.target) : null) : S.found[k][S.side]; if (p && !(k === 'axis' && len(sub(p, S.marks.target!)) < 8)) { S.marks[k] = p; S.auto.add(k); } else if (S.auto.has(k)) { delete S.marks[k]; S.auto.delete(k); } }
}

// ---------- 2. Sỏi ----------
const stoneOptions = () => ({ seedHU: +inp('seedHU').value || 130, minPeak: +inp('minPeak').value || 200, minVolume: +inp('minVol').value || 5 });
function runAuto() {
  S.box = null; S.byHand = false; inp('findStones').disabled = true; const r = kidneyStones(S.vol!, S.organs!, stoneOptions());
  S.stones = r.stones.filter((s) => s.included || (!s.touchesEdge && (s.nearGas || s.protrudes || s.volume > 15))).slice(0, 250); paintStones();
  const load = (q: Side) => S.stones!.filter((s) => s.included && s.side === q).reduce((a, s) => a + s.volume, 0); if (!S.marks.target && load('R') + load('L')) { const side: Side = load('R') >= load('L') ? 'R' : 'L'; if (side !== S.side) { S.side = side; loadShift(); } }
  const k = (['R', 'L'] as Side[]).filter((s) => r.boxes[s]).map((s) => `thận ${sideName(s)} ${fmt(organVolume(S.organs!, s === 'R' ? 'kidney_right' : 'kidney_left'))} ml`); if (k.length) msg('aiMsg', `Đã nhận ra ${k.join(', ')}. Sỏi được tìm trong nhu mô, xoang thận và bể thận.`);
  const c = S.stones[0]?.included ? S.stones[0].centroid : null; if (c) setCross(c); stonesChanged(); sync3D();
}
function paintStones() {
  const v = S.vol!, [nx, ny] = v.dims, lo: Vec3 = [1e9, 1e9, 1e9], hi = [-1, -1, -1]; S.labels = null; if (!S.stones?.length) return;
  for (const s of S.stones) for (const p of s.voxels) { const q = [p % nx, ((p / nx) | 0) % ny, (p / (nx * ny)) | 0]; for (let k = 0; k < 3; k++) { if (q[k] < lo[k]) lo[k] = q[k]; if (q[k] > hi[k]) hi[k] = q[k]; } }
  const dims = hi.map((h, k) => h - lo[k] + 1) as Vec3, data = new Uint8Array(dims[0] * dims[1] * dims[2]);
  S.stones.forEach((s, i) => { for (const p of s.voxels) data[(p % nx) - lo[0] + dims[0] * ((((p / nx) | 0) % ny) - lo[1] + dims[1] * (((p / (nx * ny)) | 0) - lo[2]))] = i + 1; }); S.labels = { lo, dims, data };
}
function boxChanged() { S.stones = null; S.labels = null; inp('findStones').disabled = !S.box; $('stones').hidden = $('stoneHint').hidden = $('showOut').hidden = $('scoreBox').hidden = true; msg('stoneMsg', ''); refresh(); }
function placeBox() { const v = S.vol!, m = volumeMax(v), h: Vec3 = [45, 45, 70]; S.box = { min: S.cross.map((c, k) => Math.max(v.origin[k], c - h[k])) as Vec3, max: S.cross.map((c, k) => Math.min(m[k], c + h[k])) as Vec3 }; boxChanged(); }
function runStones() {
  S.byHand = true; const mid = midlineAt((S.box!.min[2] + S.box!.max[2]) / 2);
  S.stones = segmentStones(S.vol!, S.box!, stoneOptions()).slice(0, 250); for (const x of S.stones) x.side = Number.isFinite(mid) ? (x.centroid[0] < mid ? 'R' : 'L') : null;
  paintStones();
  const c = S.stones[0]?.included ? S.stones[0].centroid : null; if (c) setCross(c);
  stonesChanged();
}
function stonesChanged() {
  const list = S.stones ?? [], t = summarize(list);
  $('stones').hidden = $('stoneHint').hidden = !list.length;
  const auto = (s: Stone) => s.touchesEdge || s.outside || (s.nearGas && S.byHand), doubt = S.byHand ? 0 : list.filter((s) => (s.nearGas || s.protrudes) && !s.outside && !s.included).length, hidden = list.filter((s) => auto(s) && !s.included).length;
  if (!S.stones) msg('stoneMsg', ''); else if (!t.count && !S.byHand) msg('stoneMsg', 'Không thấy viên nào đạt ngưỡng ở hai thận. Nếu trên ảnh vẫn thấy sỏi, hãy hạ ngưỡng dò hoặc khoanh tay.', true);
  else if (!list.length) msg('stoneMsg', 'Không thấy cấu trúc nào đạt ngưỡng trong vùng khoanh. Kiểm tra vùng khoanh, hoặc hạ ngưỡng dò.', true);
  else if (t.count > (S.byHand ? 12 : 24)) msg('stoneMsg', `Có tới ${t.count} viên. ${S.byHand ? 'Vùng khoanh có thể lẫn ruột hoặc xương, hoặc phim quá nhiễu.' : 'Phim có thể có thuốc cản quang trong đài bể thận, hoặc quá nhiễu.'} Hãy kiểm tra từng viên trên ảnh.`, true); else if (doubt) msg('stoneMsg', `${doubt} cấu trúc ở rìa thận, sát ruột hoặc nhô ra ngoài thận, nên chưa được tính. Xem trên ảnh rồi đánh dấu nếu đúng là sỏi.`, true); else msg('stoneMsg', '');
  $('showOut').hidden = !hidden; $('showOut').textContent = S.showOut ? 'Ẩn các cấu trúc đã loại' : `Hiện ${hidden} cấu trúc đã loại`;
  $('stones').querySelector('tbody')!.replaceChildren(...list.flatMap((s, i) => {
    if (auto(s) && !s.included && !S.showOut) return [];
    const c = el('input', { type: 'checkbox', checked: s.included, title: 'Tính là sỏi' }) as HTMLInputElement; c.setAttribute('aria-label', `Tính ${s.id} là sỏi`);
    c.onchange = () => { s.included = c.checked; stonesChanged(); void replan(); };
    const tr = el('tr', { className: s.included ? '' : 'out' }, el('td', {}, c), el('td', {}, chip(stoneColor(i)), `${s.id}${s.side ? ` ${sideName(s.side)}` : ''}`), el('td', {}, fmt(s.volume)), el('td', {}, `${fmt(s.maxDiameter, 1)} × ${fmt(s.width, 1)}`), el('td', {}, fmt(s.meanHU)));
    tr.onclick = (e) => { if (e.target !== c) setCross(s.centroid); }; if (auto(s) || s.nearGas || s.protrudes) tr.title = s.touchesEdge ? 'Chạm biên vùng khoanh' : s.outside ? 'Ngoài vùng thận' : s.nearGas ? 'Nằm sát ruột' : 'Nhô ra ngoài thận'; return [tr];
  }));
  const foot = (name: string, x: Stone[]) => { const q = summarize(x); return el('tr', {}, el('td', {}), el('td', {}, `${name}${q.count} viên`), el('td', {}, fmt(q.volume)), el('td', {}, fmt(q.largest, 1)), el('td', {})); }, both = (['R', 'L'] as Side[]).filter((q) => list.some((x) => x.included && x.side === q));
  $('stones').querySelector('tfoot')!.replaceChildren(...(both.length > 1 ? both.map((q) => foot(`${q === 'R' ? 'Phải' : 'Trái'}: `, list.filter((x) => x.side === q))) : [foot('', list)])); scoreChanged();
  refresh();
}
function score() {
  const own = (S.stones ?? []).filter((s) => s.included && (!s.side || s.side === S.side)); if (!own.length) return null;
  const t = summarize(own), hu = own.reduce((a, s) => a + s.meanHU * s.volume, 0) / t.volume, tract = S.path?.depth ?? null; // chiều dài đường hầm tính theo đường kim đang chọn
  return { ...stoneScore(t.area, tract ?? 0, $<HTMLSelectElement>('scO').value as Obstruction, $<HTMLSelectElement>('scN').value as Calyces, hu), area: t.area, hu, mm: tract };
}
function scoreRows(): [string, string][] {
  const r = score(); if (!r) return []; const d = (n: number) => `${n} điểm`;
  return [[`Tổng, thận ${sideName()}`, r.mm === null ? 'chờ chọn đường kim' : `${r.total} / 13`], [`Kích thước ${fmt(r.area)} mm²`, d(r.size)], [r.mm === null ? 'Chiều dài đường hầm: chưa có' : `Chiều dài đường hầm ${fmt(r.mm)} mm`, r.mm === null ? '' : d(r.tract)], ['Ứ nước', d(r.obstruction)], ['Số đài có sỏi', d(r.calyces)], [`Đậm độ trung bình ${fmt(r.hu)} HU`, d(r.essence)]];
}
function scoreChanged() { const r = scoreRows(); $('scoreBox').hidden = !r.length; dl('score', r); inp('csv').disabled = !S.stones?.length; inp('stl').disabled = !S.stones?.some((s) => s.included); }
const chip = (c: string) => { const e = el('i', { className: 'chip' }); e.style.background = c; if (c === '#ffffff') e.style.border = '1px solid #48605c'; return e; };

// ---------- 3. Mốc ----------
function marksChanged() {
  $('marks').replaceChildren(...MARKS.map((m) => {
    const p = S.marks[m.key], set = el('button', {}, p ? 'Đặt lại' : 'Đặt') as HTMLButtonElement, del = el('button', { hidden: !p, title: 'Xóa mốc' }, 'Xóa') as HTMLButtonElement;
    set.id = `set-${m.key}`; set.onclick = () => setMark(m.key, [...S.cross]); del.onclick = () => setMark(m.key, undefined); set.setAttribute('aria-label', `Đặt ${m.name} tại con trỏ`);
    const name = el('b', {}, m.name); if (p) { name.style.cursor = 'pointer'; name.title = 'Đưa con trỏ tới mốc'; name.onclick = () => setCross(p); }
    return el('div', { className: 'mark' }, chip(m.color), el('div', {}, name, el('small', {}, p ? (S.auto.has(m.key) ? 'Tự nhận ra. Kiểm tra lại trên ảnh.' : 'Đã đặt.') + (m.key === 'target' ? ` Thận ${sideName()}.` : '') : m.hint)), set, del);
  }));
  inp('suggest').disabled = !S.marks.target;
}
function setMark(k: MarkKey, p: Vec3 | undefined) {
  if (p) S.marks[k] = p; else delete S.marks[k]; S.auto.delete(k);
  if (k === 'target' || k === 'midline') {
    const t = S.marks.target;
    if (t) { const mid = midlineAt(t[2]), side: Side = t[0] < (Number.isFinite(mid) ? mid : (S.vol!.origin[0] + volumeMax(S.vol!)[0]) / 2) ? 'R' : 'L'; if (side !== S.side) { S.side = side; loadShift(); } }
  }
  if (k === 'target' || k === 'axis') { S.path = null; S.paths = []; S.map = null; msg('pathMsg', ''); }
  if (p && k === 'target') autoMarks(); // các mốc còn lại lấy theo bên thận của đài đích
  marksChanged(); planChanged();
}

// ---------- 4. Đường đâm ----------
const num = (id: string, d: number) => { const v = parseFloat(inp(id).value); return Number.isFinite(v) ? v : d; };
const pathOptions = (): Partial<PathOptions> => ({ axialMin: num('axMin', 15), axialMax: num('axMax', 70), ccMax: num('ccMax', 40), minBone: num('mBone', 5), minLung: num('mLung', 15), minGas: num('mGas', 10), minOrgan: num('mOrg', 5), axisPoint: S.marks.axis });
function anatomyForPath() { // sỏi và thuốc cản quang ở đài đích không phải vật cản
  const inc = (S.stones ?? []).filter((s) => s.included), key = inc.map((s) => s.id + s.voxels.length).join() + S.marks.target!.map((v) => v.toFixed(0));
  if (key !== S.anatKey) { S.anat = buildAnatomy(S.vol!, inc.map((s) => s.voxels), S.marks.target, S.organs); S.anatKey = key; }
  return S.anat!;
}
function scan(pick: boolean) {
  const r = suggestPaths(S.vol!, anatomyForPath(), S.marks.target!, S.side, pathOptions());
  S.paths = r.paths; S.map = r.map; if (pick) S.path = r.paths[0] ?? null; skinPatch();
  const w = r.wider, hint = w ? ` Ngoài giới hạn góc đang đặt có hướng rộng chỗ hơn: ${leans(w).join(', ')}, dung sai ±${fmt(w.tolerance!)}°. Bấm vào ô đó trên bản đồ góc nếu muốn xem.${w.axial < num('axMin', 15) ? ' Hướng gần thẳng đứng thường xuyên qua khối cơ cạnh cột sống.' : ''}` : '';
  if (r.paths.length) msg('pathMsg', hint.trim());
  else {
    const NAME: Record<Reason, string> = { bone: 'vướng xương', lung: 'quá gần phổi', gas: 'quá gần ruột', liver: 'qua gan', spleen: 'qua lách', other: 'quá gần tạng hoặc mạch máu khác', outside: 'da nằm ngoài trường chụp', depth: `sâu quá ${PATH_DEFAULTS.maxDepth} mm` };
    msg('pathMsg', `Không có đường nào đạt giới hạn an toàn trong ${r.tested} hướng đã thử: ${(Object.keys(NAME) as Reason[]).filter((k) => r.rejected[k]).sort((x, y) => r.rejected[y] - r.rejected[x]).map((k) => `${r.rejected[k]} hướng ${NAME[k]}`).join(', ')}. Hãy chọn đài khác hoặc xem lại giới hạn.${hint}`, true);
  }
}
/** Tính lại đường kim và bản đồ góc khi sỏi, cơ quan hoặc giới hạn thay đổi, giữ nguyên hướng kim đang chọn. */
async function replan() {
  if (S.marks.target && (S.path || S.map)) await busy('Đang tính lại đường đâm', () => { const p = S.path; if (S.map) scan(false); if (p) S.path = evaluatePath(S.vol!, anatomyForPath(), S.marks.target!, p.axial, p.cc, S.side, pathOptions()); });
  planChanged();
}
async function runSuggest() { await busy('Đang tìm đường đâm', () => scan(true)); planChanged(); }
/** Tô vùng da chọc được lên hình 3D. */
function skinPatch() {
  const m = S.map; if (!m || !scene) return scene?.setPatch(null); const n = m.axial.length, P: number[] = [], C: number[] = [], id = new Int32Array(m.cells.length).fill(-1), ix: number[] = [];
  m.cells.forEach((c, i) => { if (!c.path) return; const o = unit(sub(c.path.entry, c.path.target)), e = add(c.path.entry, mul(o, 1.5)), t = Math.min(1, c.tolerance / 15); id[i] = P.length / 3; P.push(...e); C.push(...(c.ok ? [0.55 - 0.5 * t, 0.95 - 0.25 * t, 0.85 - 0.25 * t, 0.85] : [0.25, 0.27, 0.27, 0.34])); });
  for (let j = 0; j + 1 < m.cc.length; j++) for (let i = 0; i + 1 < n; i++) { const q = [j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i], v = q.map((k) => id[k]); if (v.some((k) => k < 0)) continue; const e = q.map((k) => m.cells[k].path!.entry); if (Math.max(len(sub(e[0], e[2])), len(sub(e[1], e[3]))) > 40) continue; ix.push(v[0], v[1], v[2], v[0], v[2], v[3]); }
  scene.setPatch(ix.length && inp('patch').checked ? { positions: new Float32Array(P), colors: new Float32Array(C), indices: new Uint32Array(ix) } : null);
}
const toleranceAt = (p: NeedlePath): number | null => { const m = S.map; if (!m) return null; const i = Math.round((p.axial - MAP_RANGE.axial[0]) / MAP_RANGE.step), j = Math.round((p.cc - MAP_RANGE.cc[0]) / MAP_RANGE.step); return i < 0 || j < 0 || i >= m.axial.length || j >= m.cc.length ? null : p.violations.length ? 0 : m.cells[j * m.axial.length + i].tolerance; };
function manual(axial: number, cc: number) {
  const p = evaluatePath(S.vol!, anatomyForPath(), S.marks.target!, axial, cc, S.side, pathOptions());
  if (p) { S.path = p; msg('pathMsg', ''); } else msg('pathMsg', 'Hướng này đi ra ngoài trường chụp trước khi gặp da, nên không tính được điểm vào.', true);
  planChanged();
}
const WHERE = (v: number, up: string, down: string) => `${fmt(Math.abs(v))} mm ${v >= 0 ? up : down}`;
const lean = (v: number, up: string, down: string) => (Math.abs(v) < 0.5 ? '0°' : `${fmt(Math.abs(v))}° ${v > 0 ? up : down}`);
/** Góc tính theo bàn mổ, đã chỉnh theo tư thế thân. */
const onTable = (p: { axial: number; cc: number }) => tableAngles(p.axial, p.cc, S.side, S.posture);
const eyeAngles = (p: { axial: number; cc: number }) => { const t = onTable(p); return carmAngles(t.axial, t.cc); };
const tilted = () => S.posture.roll !== 0 || S.posture.pitch !== 0;
const steer = (q: { axial: number; cc: number }) => leans(onTable(q));
const leans = (p: { axial: number; cc: number }) => [lean(p.axial, 'vào trong', 'ra ngoài'), lean(p.cc, 'lên đầu', 'xuống chân')];
const gap = (v: number) => (v > 999 ? 'không thấy trong phim' : `${fmt(v)} mm`);

function facts(p: NeedlePath) {
  const s = S.skin, out: { skin: [string, string][]; needle: [string, string][]; alerts: { text: string; info?: boolean }[] } = { skin: [], needle: [], alerts: [] };
  if (s) {
    out.skin.push([`Cách đường mỏm gai, sang ${sideName()}`, `${fmt(s.lateral)} mm`]);
    if (s.arc !== null) out.skin.push(['Đo bằng thước dây trên da', `${fmt(s.arc)} mm`]);
    if (s.rib12) out.skin.push(['So với đầu xương sườn 12', WHERE(s.rib12.cranial, 'về phía đầu', 'về phía chân')], ['', WHERE(s.rib12.lateral, 'ra ngoài', 'vào trong')]);
    if (s.crest) out.skin.push(['So với đỉnh mào chậu', WHERE(s.crest.cranial, 'về phía đầu', 'về phía chân')], ['', WHERE(s.crest.lateral, 'ra ngoài', 'vào trong')]);
  }
  const [a, c] = steer(p), hub = sideName(), away = sideName(S.side === 'R' ? 'L' : 'R'), eye = eyeAngles(p), tol = toleranceAt(p), o = { ...PATH_DEFAULTS, ...pathOptions() };
  out.needle.push(['Góc ngang, so với phương thẳng đứng', a], ['Góc đầu–chân', c], ['Góc giữa kim và mặt bàn', `${fmt(onTable(p).fromTable)}°`], ['Độ sâu từ da đến đài', `${fmt(p.depth)} mm`]);
  if (tilted()) { const [x, y] = leans(p); out.needle.push(['Góc theo phim, chưa chỉnh tư thế', `${x}; ${y}`]); }
  if (tol !== null) out.needle.push(['Dung sai góc', tol < 1 ? 'dưới 1°' : `±${fmt(tol)}°`]);
  if (p.axisDeviation !== undefined) out.needle.push([S.auto.has('axis') ? 'Lệch so với hướng vào xoang thận' : 'Lệch so với trục đài', `${fmt(p.axisDeviation)}°`]);
  out.needle.push(['C-arm ngắm dọc kim, đầu thu xoay', lean(eye.orbital, `sang ${hub}`, `sang ${away}`)], ['C-arm ngắm dọc kim, đầu thu nghiêng', lean(eye.tilt, 'về phía chân', 'về phía đầu')]);
  const level: RibLevel = S.organs ? ribLevel(S.organs, S.side, p.entry, p.target) : 'unknown';
  if (level !== 'unknown') out.needle.push(['So với xương sườn', { below12: 'dưới sườn 12', above12: 'trên sườn 12', above11: 'trên sườn 11' }[level]]);
  out.needle.push(['Cách xương gần nhất', gap(p.clearance.bone)], ['Cách phổi gần nhất', gap(p.clearance.lung)], [S.organs ? 'Cách ruột gần nhất' : 'Cách khí ruột gần nhất', gap(p.clearance.gas)]);
  if (S.organs) out.needle.push(...(S.side === 'R' ? [['Cách gan gần nhất', gap(p.clearance.liver)]] : [['Cách lách gần nhất', gap(p.clearance.spleen)]]) as [string, string][]);
  const bad = (k: NeedlePath['violations'][number], text: string) => { if (p.violations.includes(k)) out.alerts.push({ text }); };
  bad('bone', `Đường kim cách xương dưới ${fmt(o.minBone)} mm.`); bad('lung', `Đường kim cách phổi dưới ${fmt(o.minLung)} mm: nguy cơ tổn thương màng phổi.`); bad('gas', `Đường kim cách ruột dưới ${fmt(o.minGas)} mm: nguy cơ tổn thương đại tràng.`);
  bad('liver', `Đường kim cách gan dưới ${fmt(o.minOrgan)} mm.`); bad('spleen', `Đường kim cách lách dưới ${fmt(o.minOrgan)} mm.`); bad('other', `Đường kim cách túi mật, dạ dày, tụy hoặc mạch máu lớn dưới ${fmt(o.minOrgan)} mm.`); bad('depth', `Đường kim sâu quá ${fmt(o.maxDepth)} mm.`);
  if (level === 'above12' || level === 'above11') out.alerts.push({ text: `Đường kim đi trên xương sườn ${level === 'above12' ? 12 : 11}. Biến chứng của đường chọc trên sườn là 16,3 % so với 4,5 % khi chọc dưới sườn (Munver 2001). Kiểm tra màng phổi trên lát dọc kim.` });
  if (tol !== null && tol < 3 && !p.violations.length) out.alerts.push({ text: `Dung sai chỉ khoảng ${tol < 1 ? 'dưới 1' : fmt(tol)}°: tay lệch nhẹ là chạm giới hạn an toàn.` });
  if (p.axisDeviation !== undefined && p.axisDeviation > (S.auto.has('axis') ? 90 : 60)) out.alerts.push({ text: `Đường kim lệch ${fmt(p.axisDeviation)}° so với ${S.auto.has('axis') ? 'hướng vào xoang thận' : 'trục đài'}: từ đài này ống soi cứng khó vào bể thận. Cân nhắc đài khác hoặc kiểm tra lại mốc trục đài.` });
  if (S.organs) { const r = kidneyRegion(S.organs, S.side), i = organIndex(S.organs, p.target); if (r && (i < 0 || !r.mask[i])) out.alerts.push({ text: 'Đài đích nằm ngoài vùng thận mà phần mềm nhận ra. Kiểm tra lại vị trí đài đích.' }); }
  else out.alerts.push({ text: 'Chưa có kết quả nhận diện cơ quan: đường kim mới chỉ tránh xương, phổi và ruột có hơi.' });
  if (level === 'unknown' && s?.rib12 && s.rib12.cranial > 0) out.alerts.push({ text: 'Điểm vào nằm cao hơn đầu xương sườn 12. Kiểm tra màng phổi trên lát dọc kim.' });
  if (s && s.arc === null) out.alerts.push({ text: 'Da lưng nằm ngoài khung ảnh, nên không đo được khoảng cách theo mặt da.', info: true });
  if (level === 'unknown' && !s?.rib12) out.alerts.push({ text: 'Chưa đặt mốc đầu xương sườn 12, nên chưa biết đường chọc trên hay dưới sườn.', info: true });
  if (!S.anat!.hasLung) out.alerts.push({ text: 'Không thấy phổi trong trường chụp: chưa kiểm tra được khoảng cách tới phổi.' });
  return out;
}
const shiftSource = () => { const v = shiftNow(), same = (d: typeof v) => d.cranial === v.cranial && d.ventral === v.ventral && d.medial === v.medial; return same(SHIFT_DEFAULTS[S.side]) ? 'Mức dịch theo trung bình của Deshmukh 2022 [2].' : same(SHIFT_CTC[S.side]) ? 'Mức dịch theo trung bình tự đo trên CT công khai (CT COLONOGRAPHY).' : 'Mức dịch do người dùng nhập.'; };
const supineError = () => `Đối chiếu trên ${SUPINE_ERROR.people} người có cả phim ngửa và phim sấp: đường kim tính từ phim ngửa trượt đài trung vị ${SUPINE_ERROR.medianMiss} mm, 1 trong 10 thận trượt từ ${SUPINE_ERROR.p90Miss} mm. Chụp CT ở tư thế nằm sấp thì tránh được phần lớn sai lệch này.`;
function shiftFacts(p: NeedlePath) {
  const r = shiftScenario(p.entry, p.target, S.side, shiftNow()), g = needleGeometry(p.entry, p.target, S.side), [a, c] = steer(g), [a2, c2] = steer(r.geometry);
  return { rows: [['Góc ngang', a, a2], ['Góc đầu–chân', c, c2], ['Độ sâu', `${fmt(g.depth)} mm`, `${fmt(r.geometry.depth)} mm`]], miss: r.miss };
}
const near = (q: NeedlePath) => { const N = { bone: 'xương', lung: 'phổi', gas: 'ruột', liver: 'gan', spleen: 'lách', other: 'tạng khác' }, l = HAZARDS.filter((k) => q.clearance[k] < 60).map((k) => `${N[k]} ${fmt(q.clearance[k])} mm`); return l.length ? `Cách ${l.join(', ')}` : 'Không có vật cản trong 60 mm'; };
const dl = (id: string, rows: [string, string][]) => $(id).replaceChildren(...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
function planChanged() {
  if (!S.vol) return;
  const p = S.path;
  S.skin = p && S.anat ? skinPosition(S.vol, S.anat, p.entry, S.side, { midlineX: S.marks.midline?.[0] ?? S.found?.midline?.(p.entry[2]), rib12: S.marks.rib12, crest: S.marks.crest }) : null;
  $('plan').hidden = !p; $('alongRow').hidden = !p; if (!p && S.along) { S.along = false; inp('along').checked = false; planes(); }
  $('phiRow').hidden = !S.along; $('mapBox').hidden = !S.map; if (!S.map) scene?.setPatch(null);
  angleMap.map = S.map; angleMap.paths = S.paths; angleMap.at = p && { axial: p.axial, cc: p.cc }; { const o = { ...PATH_DEFAULTS, ...pathOptions() }; angleMap.limits = { axMin: o.axialMin, axMax: o.axialMax, ccMax: o.ccMax }; } if (S.map) requestAnimationFrame(() => angleMap.draw());
  $('paths').replaceChildren(...S.paths.map((q, i) => {
    const [a, c] = steer(q), b = el('button', { className: 'path' + (p && p.axial === q.axial && p.cc === q.cc ? ' on' : '') }, `Đường ${i + 1}: ${a}, ${c}`, el('small', {}, `Sâu ${fmt(q.depth)} mm${q.tolerance !== undefined ? `, dung sai ±${fmt(q.tolerance)}°` : ''}. ${near(q)}${q.axisDeviation !== undefined ? `. ${S.auto.has('axis') ? 'Lệch hướng vào xoang thận' : 'Lệch trục đài'} ${fmt(q.axisDeviation)}°` : ''}`));
    b.onclick = () => { S.path = q; planChanged(); }; return b;
  }));
  if (p) {
    for (const [k, r] of [['Ax', p.axial], ['Cc', p.cc]] as const) { if (document.activeElement !== inp('r' + k)) inp('r' + k).value = String(r); $('o' + k).textContent = `${fmt(r, 1)}°`; }
    const f = facts(p); dl('skin', f.skin); dl('needle', f.needle); $('alerts').replaceChildren(...f.alerts.map((x) => el('li', { className: x.info ? 'info' : '' }, x.text)));
    const s = shiftFacts(p); $('shift').querySelector('tbody')!.replaceChildren(...s.rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c)))));
    msg('miss', `Nếu giữ nguyên góc theo phim, mũi kim sẽ cách đài ${fmt(s.miss)} mm.`, s.miss > 5);
  }
  sync3D(); scoreChanged(); refresh();
}
function planes() { views[1].plane = S.along ? 'n1' : 'sa'; views[2].plane = S.along ? 'n2' : 'co'; if (S.vol) { views[1].fit(S.vol); views[2].fit(S.vol); } $('phiRow').hidden = !S.along; redraw(); }

// ---------- Trạng thái chung ----------
function refresh() {
  const on = !!S.vol; for (const id of ['s2', 's3', 's4', 's5']) $(id).classList.toggle('off', !on);
  const t = S.stones && summarize(S.stones), p = S.path, cells: [string, string, string, string?][] = [];
  const by = (q: Side) => S.stones!.filter((x) => x.included && x.side === q).length;
  if (t) cells.push(['Số sỏi', fmt(t.count), by('R') && by('L') ? `viên: phải ${by('R')}, trái ${by('L')}` : t.count && (by('R') || by('L')) ? `viên, thận ${by('R') ? 'phải' : 'trái'}` : 'viên'], ['Tổng thể tích', fmt(t.volume), 'mm³'], ['Viên lớn nhất', fmt(t.largest, 1), 'mm']);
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
      if (p && !fluoro.failed) { // hai ảnh C-arm mô phỏng: trước–sau và ngắm dọc kim
        const keep = [fluoro.orbital, fluoro.tilt], was = S.carm; carmMode(true); await new Promise((f) => setTimeout(f, 60));
        for (const [k, t] of [['ap', 'C-arm mô phỏng, trước–sau'], ['eye', 'C-arm dọc kim']] as const) { aim(k); drawCarm(false); const c = document.createElement('canvas'), q = $<HTMLCanvasElement>('carm'), g = c.getContext('2d')!; c.width = 960; c.height = 800; g.fillStyle = '#05100f'; g.fillRect(0, 0, 960, 800); const r = 800 / Math.min(q.width, q.height); g.drawImage(q, (960 - q.width * r) / 2, (800 - q.height * r) / 2, q.width * r, q.height * r); images.push({ title: k === 'ap' ? t : `${t}: xoay ${lean(fluoro.orbital, sideName(), sideName(S.side === 'R' ? 'L' : 'R'))}, nghiêng ${lean(fluoro.tilt, 'chân', 'đầu')}`, data: c.toDataURL('image/jpeg', 0.9) }); }
        [fluoro.orbital, fluoro.tilt] = keep; carmMode(was);
      }
      const f = p && facts(p), s = p && S.supine ? shiftFacts(p) : null;
      return buildReport({
        meta: v.meta, anonymous: inp('anon').checked, supine: S.supine, side: p || S.marks.target ? sideName() : null, spacing: v.spacing, note: $<HTMLTextAreaElement>('note').value.trim(),
        stones: S.stones && S.stones.filter((x) => x.included).map((x) => [`${x.id}${x.side ? ` ${sideName(x.side)}` : ''}`, fmt(x.volume), `${fmt(x.maxDiameter, 1)} × ${fmt(x.width, 1)}`, fmt(x.meanHU), fmt(x.threshold)]), total: S.stones && (() => { const t = summarize(S.stones!); return [`${t.count} viên`, fmt(t.volume), fmt(t.largest, 1)]; })(),
        excluded: (() => { const o = (S.stones ?? []).filter((x) => !x.included), n = (q: (x: Stone) => boolean) => o.filter(q).length, e = n((x) => x.touchesEdge), k = n((x) => !x.touchesEdge && x.outside), g = n((x) => !x.touchesEdge && !x.outside && x.nearGas), h = n((x) => !x.touchesEdge && !x.outside && !x.nearGas && x.protrudes), m = o.length - e - k - g - h; return o.length ? `Không tính ${o.length} cấu trúc: ${[e && `${e} chạm biên vùng khoanh`, k && `${k} ngoài vùng thận`, g && `${g} nằm sát ruột`, h && `${h} nhô ra ngoài thận`, m && `${m} do người dùng bỏ chọn`].filter(Boolean).join(', ')}.` : undefined; })(),
        organs: !!S.organs, score: S.path ? scoreRows() : [], posture: tilted() ? S.posture : null,
        plan: f && { skin: f.skin, needle: f.needle, alerts: f.alerts.map((x) => x.text), checks: CHECKS.map((c, i) => [c, inp(`chk${i}`).checked]) }, shift: s && { ...s, values: shiftNow(), source: shiftSource(), error: supineError() }, images,
      });
    });
    const r = await saveFile(blob, `ke-hoach-PCNL-${inp('anon').checked || !v.meta.patientId ? 'an-danh' : v.meta.patientId.replace(/[^\w-]+/g, '_')}-${stamp()}.pdf`);
    msg('pdfMsg', r === 'saved' ? 'Đã xuất báo cáo.' : 'Chưa lưu báo cáo.');
  } catch (e) { msg('pdfMsg', (e as Error).message, true); }
}
async function demo() {
  await busy('Đang dựng ca mẫu mô phỏng', async (say) => {
    S.series = []; $('series').replaceChildren(); S.vol = null; await start(makePhantom(), say); await aiJob;
    msg('aiMsg', 'Ca mẫu dùng bản đồ cơ quan dựng sẵn. Với phim thật, mô hình học máy tự nhận diện.'); setMark('target', [...DEMO_TARGET]); setMark('axis', [...DEMO_AXIS]);
  });
  await runSuggest(); setCross(DEMO_TARGET);
}

// ---------- Lưu và mở kế hoạch ----------
const LIMITS = ['axMin', 'axMax', 'ccMax', 'mBone', 'mLung', 'mGas', 'mOrg', 'seedHU', 'minPeak', 'minVol'];
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
async function saveBlob(blob: Blob, name: string) { try { msg('pdfMsg', (await saveFile(blob, name)) === 'saved' ? `Đã lưu ${name}.` : 'Chưa lưu file.'); } catch (e) { msg('pdfMsg', (e as Error).message, true); } }
function planFile(): PlanFile {
  const hand = Object.fromEntries(Object.entries(S.marks).filter(([k]) => !S.auto.has(k as MarkKey))) as Record<string, Vec3>, def = (s: Stone) => !s.touchesEdge && !s.nearGas && !s.protrudes && !s.outside;
  return { app: 'pcnl-planner', version: 1, series: S.vol!.meta.seriesUid, side: S.side, supine: S.supine, marks: hand, needle: S.path && { axial: S.path.axial, cc: S.path.cc }, limits: Object.fromEntries(LIMITS.map((k) => [k, inp(k).value])), posture: S.posture, shift: shiftNow(), box: S.byHand ? S.box : null,
    excluded: (S.stones ?? []).filter((x) => !x.included && def(x)).map((x) => x.centroid), added: (S.stones ?? []).filter((x) => x.included && !def(x)).map((x) => x.centroid), note: $<HTMLTextAreaElement>('note').value, score: { obstruction: $<HTMLSelectElement>('scO').value, calyces: $<HTMLSelectElement>('scN').value } };
}
async function openPlan(f: File) {
  try {
    if (!S.vol) return; const p = parsePlan(await f.text(), S.vol.meta.seriesUid); await busy('Đang mở kế hoạch', async () => {
      await aiJob; for (const k of LIMITS) if (p.limits[k]) inp(k).value = p.limits[k];
      S.supine = p.supine; $<HTMLSelectElement>('pos').value = p.supine ? 'S' : 'P'; if (p.box) { S.box = p.box; runStones(); } else if (S.organs) runAuto();
      for (const s of S.stones ?? []) { const hit = (l: Vec3[]) => l.some((c) => len(sub(c, s.centroid)) < 1.5); if (hit(p.excluded)) s.included = false; if (hit(p.added)) s.included = true; }
      $<HTMLSelectElement>('scO').value = p.score.obstruction; $<HTMLSelectElement>('scN').value = p.score.calyces; $<HTMLTextAreaElement>('note').value = p.note; if (S.stones) stonesChanged();
      S.side = p.side; for (const m of MARKS) { if (p.marks[m.key]) setMark(m.key, p.marks[m.key]); else if (!S.auto.has(m.key)) setMark(m.key, undefined); }
      position(); inp('shC').value = String(p.shift.cranial); inp('shV').value = String(p.shift.ventral); inp('shM').value = String(p.shift.medial); S.posture = p.posture; inp('roll').value = String(p.posture.roll); inp('pitch').value = String(p.posture.pitch);
      if (S.marks.target) { scan(false); if (p.needle) manual(p.needle.axial, p.needle.cc); setCross(S.marks.target); } planChanged();
    }); msg('pdfMsg', 'Đã mở kế hoạch.');
  } catch (e) { msg('pdfMsg', (e as Error).message, true); }
}

// ---------- Sự kiện ----------
{
  initPacs(take);
  $('pickDir').onclick = () => inp('fDir').click(); $('pickFile').onclick = () => inp('fFile').click();
  for (const id of ['fDir', 'fFile']) inp(id).onchange = async () => { const f = [...inp(id).files!]; inp(id).value = ''; await take(f); };
  const drop = $('drop');
  addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); }); addEventListener('dragleave', (e) => { if (!e.relatedTarget) drop.classList.remove('over'); });
  addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer) await take(await dropped(e.dataTransfer)); });
  $('demo').onclick = demo;
  $<HTMLSelectElement>('pos').onchange = (e) => { S.supine = (e.target as HTMLSelectElement).value === 'S'; position(); };
  $('setBox').onclick = placeBox;
  $('autoStones').onclick = async () => { await busy('Đang tìm sỏi ở hai thận', runAuto); await replan(); };
  for (const id of ['scO', 'scN']) $(id).onchange = scoreChanged;
  for (const id of ['axMin', 'axMax', 'ccMax', 'mBone', 'mLung', 'mGas', 'mOrg']) inp(id).onchange = replan;
  for (const id of ['roll', 'pitch']) inp(id).oninput = () => { S.posture = { roll: Math.max(-45, Math.min(45, +inp('roll').value || 0)), pitch: Math.max(-45, Math.min(45, +inp('pitch').value || 0)) }; planChanged(); };
  angleMap.onpick = manual; angleMap.describe = (c, x, y) => [leans(onTable({ axial: x, cc: y })).join(', '), c.ok ? `An toàn, dung sai ±${fmt(c.tolerance)}°` : c.path ? `Loại: ${c.path.violations.map((v) => REASON[v].toLowerCase()).join(', ')}` : 'Da nằm ngoài phim', ...(c.path ? [`Sâu ${fmt(c.path.depth)} mm`] : [])];
  new ResizeObserver(() => angleMap.draw()).observe($('mapWrap')); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => angleMap.draw()); new MutationObserver(() => angleMap.draw()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  inp('patch').onchange = skinPatch; inp('organs').onchange = () => { scene?.showOrgans(inp('organs').checked); redraw(); };
  inp('slab').oninput = () => { $('oSlab').textContent = +inp('slab').value ? `${inp('slab').value} mm` : 'tắt'; redraw(); };
  $('ruler').onclick = () => { S.tool = S.tool === 'ruler' ? 'cross' : 'ruler'; S.ruler = null; $('ruler').setAttribute('aria-pressed', String(S.tool === 'ruler')); $('ruler').classList.toggle('on', S.tool === 'ruler'); redraw(); };
  for (const b of document.querySelectorAll<HTMLElement>('#mode3 button')) b.onclick = () => { if (b.dataset.m === 'carm' && !S.carm) aim(S.path ? 'eye' : 'ap'); carmMode(b.dataset.m === 'carm'); };
  for (const b of document.querySelectorAll<HTMLElement>('#shots button')) b.onclick = () => aim(b.dataset.s!);
  {
    const c = $('carm'); let from: [number, number] | null = null; const turn = (dx: number, dy: number) => { const k = S.side === 'R' ? 1 : -1; fluoro.orbital = Math.max(-90, Math.min(90, fluoro.orbital + dx * k)); fluoro.tilt = Math.max(-60, Math.min(60, fluoro.tilt + dy)); redraw(); };
    c.addEventListener('pointerdown', (e) => { from = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); }); c.addEventListener('pointermove', (e) => { if (!from) return; turn((e.clientX - from[0]) * 0.25, (e.clientY - from[1]) * 0.25); from = [e.clientX, e.clientY]; });
    for (const n of ['pointerup', 'pointercancel']) c.addEventListener(n, () => { from = null; }); c.addEventListener('keydown', (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { e.preventDefault(); turn(d[0], d[1]); } });
  }
  $('savePlan').onclick = () => S.vol && saveBlob(new Blob([JSON.stringify(planFile())], { type: 'application/json' }), `ke-hoach-PCNL-${stamp()}.json`);
  $('openPlan').onclick = () => inp('fPlan').click(); inp('fPlan').onchange = async () => { const f = inp('fPlan').files?.[0]; inp('fPlan').value = ''; if (f) await openPlan(f); };
  $('csv').onclick = () => saveBlob(stonesCsv(S.stones!), `soi-than-${stamp()}.csv`); $('stl').onclick = () => saveBlob(meshesStl(S.stones!.filter((s) => s.included).map((s) => s.mesh)), `soi-than-${stamp()}.stl`);
  $('findStones').onclick = async () => { await busy('Đang tìm sỏi', runStones); await replan(); };
  $('showOut').onclick = () => { S.showOut = !S.showOut; stonesChanged(); };
  $('suggest').onclick = runSuggest;
  for (const k of ['Ax', 'Cc']) inp('r' + k).oninput = () => manual(+inp('rAx').value, +inp('rCc').value);
  $('entryHere').onclick = () => { const g = needleGeometry(S.cross, S.marks.target!, S.side); if (g.depth < 15) return msg('pathMsg', 'Con trỏ đang ở sát đài đích. Hãy đưa con trỏ ra mặt da.', true); manual(g.axial, g.cc); };
  for (const id of ['shC', 'shV', 'shM']) inp(id).oninput = planChanged;
  $('shSrc').onchange = () => { loadShift(); planChanged(); };
  $('supineErr').textContent = supineError();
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
    const pts = new Map<number, [number, number]>(); let mode: 'cross' | 'ruler' | 'pan' | 'wl' | 'edge' | '' = '', edges: { axis: number; end: 'min' | 'max' }[] = [], last: [number, number] = [0, 0], spread = 0;
    const at = (e: PointerEvent): [number, number] => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('pointerdown', (e) => {
      const p = at(e); pts.set(e.pointerId, p); c.setPointerCapture(e.pointerId); last = p;
      if (pts.size === 2) { mode = 'pan'; const [a, b] = [...pts.values()]; spread = Math.hypot(a[0] - b[0], a[1] - b[1]); last = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; return; }
      edges = S.box && S.tool === 'cross' && e.button === 0 && !e.shiftKey ? v.hitEdge(S.box, ...p) : [];
      mode = e.button === 2 ? 'wl' : e.button === 1 || e.shiftKey ? 'pan' : edges.length ? 'edge' : S.tool; if (mode === 'ruler') { const w = v.toWorldPoint(...p); S.ruler = [w, w]; redraw(); }
      if (mode === 'cross') setCross(v.toWorldPoint(...p));
    });
    c.addEventListener('pointermove', (e) => {
      const p = at(e);
      if (!pts.has(e.pointerId)) { const h = S.box ? v.hitEdge(S.box, ...p) : []; c.style.cursor = h.length === 2 ? 'move' : h.length ? (Math.abs([v.frame.u, v.frame.v][0][h[0].axis]) > 0.5 ? 'ew-resize' : 'ns-resize') : ''; return; }
      pts.set(e.pointerId, p); let q = p;
      if (pts.size === 2) { const [a, b] = [...pts.values()], s = Math.hypot(a[0] - b[0], a[1] - b[1]); if (spread && s) zoom(spread / s); spread = s; q = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; }
      const dx = q[0] - last[0], dy = q[1] - last[1]; last = q;
      if (mode === 'cross') setCross(v.toWorldPoint(...p));
      else if (mode === 'ruler' && S.ruler) { S.ruler = [S.ruler[0], v.toWorldPoint(...p)]; redraw(); }
      else if (mode === 'pan') { v.pan[0] -= dx * v.mmPerPx; v.pan[1] -= dy * v.mmPerPx; redraw(); }
      else if (mode === 'wl') { S.wl = [S.wl[0] + dy * 2, Math.max(20, S.wl[1] + dx * 4)]; for (const x of document.querySelectorAll('#wl button')) x.classList.remove('on'); redraw(); }
      else if (mode === 'edge' && S.box) { const w = v.toWorldPoint(...p), m = volumeMax(S.vol!); for (const { axis: k, end } of edges) S.box[end][k] = end === 'min' ? Math.max(S.vol!.origin[k], Math.min(w[k], S.box.max[k] - 15)) : Math.min(m[k], Math.max(w[k], S.box.min[k] + 15)); if (S.stones) { boxChanged(); sync3D(); msg('stoneMsg', 'Vùng khoanh đã đổi. Bấm Tìm sỏi để đo lại.'); } redraw(); }
    });
    const end = (e: PointerEvent) => { pts.delete(e.pointerId); mode = ''; spread = 0; }; c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  });
}
