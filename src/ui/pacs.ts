import { canCapture, PacsWindow } from '../pacs/capture';
import { parseLink, type PacsLink } from '../pacs/link';
import { getSeries, listSeries, PacsError, unpack, type Fetcher, type SeriesInfo, type WebStudy } from '../pacs/web';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const asFiles = (b: Uint8Array[], ext: string) => b.map((x, i) => new File([x as Uint8Array<ArrayBuffer>], `${i + 1}.${ext}`));
const say = (text: string, bad = false) => { const e = $('pacsMsg'); e.textContent = text; e.classList.toggle('bad', bad); $('pacsBox').hidden = !text; };
const bar = (p: number | null) => { const b = $<HTMLProgressElement>('pacsBar'); b.hidden = p === null; if (p !== null) b.value = p; };
const direct: Fetcher = async (url, headers) => { const r = await fetch(url, { headers }); return { status: r.status, type: r.headers.get('content-type') ?? '', body: new Uint8Array(await r.arrayBuffer()) }; };

let win: PacsWindow | null = null, run = 0, enough = false;
const NEED_EXTENSION = 'Trình duyệt không cho trang này đọc dữ liệu từ PACS. Hãy mở phần mềm bằng bản tiện ích Chrome hoặc Edge rồi dán lại link. Hoặc tải phim từ PACS về máy (nút Tải xuống, Download, Export DICOM) rồi kéo vào đây.';

/** Cho chọn chuỗi ảnh khi ca chụp có nhiều chuỗi. Chỉ hiện CT; không ghi loại máy thì vẫn hiện. */
async function choose(all: SeriesInfo[], mine: () => boolean): Promise<SeriesInfo | null> {
  const list = all.filter((s) => (!s.modality || s.modality === 'CT') && (s.count === null || s.count >= 20)).sort((a, b) => (b.count ?? 0) - (a.count ?? 0)); if (!list.length) throw new Error('Ca chụp này không có chuỗi CT nào từ 20 lát trở lên.');
  if (list.length === 1) return list[0]; const box = $('pacsSeries'); say('Chọn chuỗi ảnh cần lấy: thì không cản quang, lát mỏng nhất.');
  try {
    return await new Promise((ok) => {
      box.replaceChildren(...list.map((s) => { const b = document.createElement('button'), n = document.createElement('small'); b.type = 'button'; b.textContent = s.description || 'Không có tên'; n.textContent = s.count ? `${s.count} lát` : 'không rõ số lát'; b.append(n); b.onclick = () => ok(s); return b; }));
      const t = setInterval(() => { if (!mine() || win?.closed) { clearInterval(t); ok(null); } }, 300);
    });
  } finally { box.replaceChildren(); }
}
async function fromWeb(f: Fetcher, w: WebStudy, mine: () => boolean, series?: string): Promise<File[] | null> {
  say('Đang đọc danh sách chuỗi ảnh'); const all = await listSeries(f, w), one = series ? all.find((s) => s.uid === series) ?? { uid: series, description: '', modality: '', count: null } : await choose(all, mine); if (!one) return null;
  say('Đang tải ảnh'); const b = await getSeries(f, w, one, (n, all) => { if (mine()) { say(`Đang tải ảnh ${n}/${all}`); bar(n / all); } }, () => !mine() || !!win?.closed); return b.length ? asFiles(b, 'dcm') : null;
}
async function fromFiles(f: Fetcher, link: PacsLink, mine: () => boolean): Promise<File[]> {
  let last: unknown; say('Đang chờ PACS đóng gói phim'); const from = win?.received ?? 0;
  const t = setInterval(() => { const mb = ((win?.received ?? 0) - from) / 1e6; if (mb > 1 && mine()) say(`Đang tải phim: ${mb.toFixed(0)} MB`); }, 500); try {
  for (const u of link.files!) { try { const r = await f(u, {}); if (r.status !== 200) throw new PacsError(r.status); const p = unpack(r.body); if (p.dicom.length || p.zip.length) return [...asFiles(p.zip, 'zip'), ...asFiles(p.dicom, 'dcm')]; throw new PacsError(-1); } catch (e) { last = e; } }
  } finally { clearInterval(t); }
  throw last;
}

/** Theo dõi cửa sổ PACS cho tới khi có đủ ảnh. Trả null nếu người dùng dừng. */
async function watch(w: PacsWindow, mine: () => boolean): Promise<File[] | null> {
  const t0 = Date.now(), tried = new Map<string, number>(); let note = '';
  while (mine()) {
    if (w.closed && !w.zip.length) { // có thể mới nhận được một phần chuỗi ảnh: không tự mở, để người dùng đối chiếu số ảnh
      const n = w.dicom.size; if (n < 20) throw new Error(`Cửa sổ PACS đã đóng khi mới nhận được ${n} ảnh. Hãy bấm Lấy phim để làm lại.`);
      $('pacsOpen').hidden = false; say(`Cửa sổ PACS đã đóng, đã nhận ${n} ảnh. Nếu số này khớp với PACS thì bấm Mở phim, không thì bấm Dừng và lấy lại.`, true); if (enough) break; await wait(200); continue;
    }
    // Thử hỏng thì quên đi để học lại từ yêu cầu kế tiếp: người dùng có thể vừa đăng nhập, hoặc vừa mở sang ca khác.
    if (w.web && Date.now() - (tried.get(w.web.study) ?? 0) < 6000) w.web = null;
    if (w.web) {
      await wait(800); // chờ trình xem gửi xong các yêu cầu đăng nhập
      try { const f = await fromWeb(w.fetcher, w.web, mine); if (f || !mine()) return f; } catch (e) { note = `${(e as Error).message} Đang chờ ảnh do trình xem tự tải. `; bar(null); if (w.web) tried.set(w.web.study, Date.now()); w.web = null; if (!mine()) return null; }
    }
    if (w.zip.length && !w.working) return asFiles(w.zip, 'zip');
    const n = w.dicom.size, late = Date.now() - t0 > 15000; $('pacsOpen').hidden = n < 20;
    if (n >= 20) say(`${note}Đã nhận ${n} ảnh. Cuộn hết chuỗi ảnh trong cửa sổ PACS, khi số này ngừng tăng thì bấm Mở phim.`);
    else if (late && w.pictures > 40 && !n) say('Trình xem này chỉ gửi ảnh đã dựng sẵn, không gửi DICOM gốc, nên không đo được thể tích và HU. Hãy tìm nút Tải xuống hoặc Export DICOM trên PACS, rồi kéo file .zip vào đây.', true);
    else say(`${note}${n ? `Đã nhận ${n} ảnh. ` : ''}Trong cửa sổ PACS: đăng nhập nếu được hỏi, rồi mở chuỗi CT bụng không cản quang.${late && !n ? ' Nếu đã mở mà vẫn chưa thấy ảnh, hãy tải lại trang đó (F5).' : ''}${!n && Date.now() - t0 > 60000 ? ' Vẫn không được thì dùng nút Tải xuống hoặc Export DICOM trên PACS, rồi kéo file .zip vào đây.' : ''}`);
    if (enough) break; await wait(400);
  }
  if (!mine()) return null; while (w.working) await wait(100); return asFiles([...w.dicom.values()], 'dcm');
}

async function load(text: string): Promise<File[] | null> {
  const id = ++run, mine = () => run === id; enough = false; const link = parseLink(text);
  if (!canCapture()) {
    if (link.kind === 'page') throw new Error(NEED_EXTENSION);
    try { return link.kind === 'file' ? await fromFiles(direct, link, mine) : await fromWeb(direct, { root: link.root!, study: link.study!, headers: {} }, mine, link.series); } catch (e) { throw e instanceof TypeError ? new Error(NEED_EXTENSION) : e; }
  }
  await win?.close(); say('Đang mở PACS'); $('pacsStop').hidden = false;
  // Link tải thẳng: vào trang gốc của máy chủ để có phiên đăng nhập, rồi tải trong trang đó.
  win = await PacsWindow.open(link.kind === 'page' ? link.url : new URL(link.url).origin + '/', link.study);
  try {
    if (link.kind !== 'page') {
      for (;;) {
        try { await wait(600); return link.kind === 'file' ? await fromFiles(win.fetcher, link, mine) : await fromWeb(win.fetcher, { root: link.root!, study: link.study!, headers: win.web?.headers ?? {} }, mine, link.series); }
        catch (e) { if (!(e instanceof PacsError) || ![401, 403, -1].includes(e.status)) throw e; }
        for (let i = 0; i < 8 && mine(); i++) { if (win.closed) throw new Error('Cửa sổ PACS đã đóng trước khi lấy được ảnh.'); say('Hãy đăng nhập trong cửa sổ PACS. Phần mềm tự thử lại sau mỗi vài giây.'); await wait(500); } if (!mine()) return null;
      }
    }
    return await watch(win, mine);
  } finally { if (mine()) { await win.close(); win = null; } }
}

export function initPacs(take: (files: File[]) => Promise<void>) {
  const input = $<HTMLInputElement>('pacsUrl'), idle = () => { bar(null); $('pacsSeries').replaceChildren(); $('pacsOpen').hidden = $('pacsStop').hidden = true; };
  $('pacs').onsubmit = async (e) => {
    e.preventDefault(); idle(); const at = run + 1;
    try { const f = await load(input.value); if (run !== at) return; idle(); say(''); if (f?.length) await take(f); } catch (x) { if (run !== at) return; idle(); say((x as Error).message, true); }
  };
  $('pacsOpen').onclick = () => { enough = true; };
  $('pacsStop').onclick = async () => { run++; idle(); say(''); await win?.close(); win = null; };
  // Bấm biểu tượng tiện ích ngay trên trang PACS: link của trang đó được điền sẵn (extension/bg.js).
  const m = /^#pacs=(.+)$/.exec(location.hash); if (m) { input.value = decodeURIComponent(m[1]); history.replaceState(null, '', location.pathname); }
}
