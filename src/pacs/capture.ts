import dicomParser from 'dicom-parser';
import { dicomwebOf } from './link';
import { unpack, type Fetcher, type Reply, type WebStudy } from './web';

/**
 * Mở link PACS trong một cửa sổ thật của trình duyệt, dùng phiên đăng nhập của chính người dùng, và ghi lại ảnh DICOM mà trình xem tải về.
 * Chạy được với mọi trình xem có tải DICOM về máy. Chỉ có trong bản tiện ích (cần quyền chrome.debugger).
 * Không gửi gì ra ngoài: mọi yêu cầu thêm đều do chính trang PACS gửi tới chính máy chủ PACS đó.
 */
declare const chrome: any;
export const canCapture = () => typeof chrome !== 'undefined' && !!chrome.debugger?.attach;

interface Source { tabId: number; sessionId?: string }
interface Request { url: string; method: string; headers: Record<string, string>; type: string; frame?: string; keep?: boolean; own?: boolean }
/** Tiêu đề do trình duyệt tự đặt hoặc chỉ đúng cho một yêu cầu; phần còn lại (Authorization, mã phiên) phải gửi kèm khi tải thêm. */
const DROP = /^(accept(-.*)?|user-agent|referer|origin|sec-.*|content-(type|length)|range|if-.*|cache-control|pragma|cookie|host|connection|upgrade-insecure-requests|:.*)$/i;
const SKIP_MIME = /^(text\/(html|css|javascript|plain|xml)|image\/|font\/|audio\/|video\/|application\/(json|dicom\+json|javascript|x-javascript|wasm|xml|font|manifest))/i;
const unbase64 = (s: string) => { const f = (Uint8Array as any).fromBase64; if (f) return f.call(Uint8Array, s) as Uint8Array; const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < b.length; i++) b[i] = t.charCodeAt(i); return b; };

const AUTO = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };

/** Chạy trong trang PACS: tải địa chỉ, giữ lại kết quả rồi trả về từng khúc. */
const PULL = `async (url, headers, key, part) => {
  const store = (globalThis.__pcnl ??= new Map());
  if (url) {
    let r = null, err = null;
    for (const credentials of ['same-origin', 'include']) { try { const q = await fetch(url, { headers, credentials }); r = q; if (q.status !== 401 && q.status !== 403 && !/text\\/html/i.test(q.headers.get('content-type') || '')) break; } catch (e) { err = e; } }
    if (!r) return { error: String(err && err.message || err) };
    const b = await r.blob(); store.set(key, { b, status: r.status, type: r.headers.get('content-type') || '' });
  }
  const s = store.get(key), size = 6 << 20, cut = s.b.slice(part * size, (part + 1) * size), last = (part + 1) * size >= s.b.size;
  const data = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1] || ''); f.onerror = () => no(f.error); f.readAsDataURL(cut); });
  if (last) store.delete(key); return { status: s.status, type: s.type, size: s.b.size, data, last };
}`;

export class PacsWindow {
  readonly dicom = new Map<string, Uint8Array>(); readonly zip: Uint8Array[] = [];
  /** Ca chụp trên máy chủ DICOMweb mà trình xem đang dùng, nếu nhận ra. */ web: (WebStudy & { at: Source; frame?: string }) | null = null;
  /** Số ảnh đã dựng sẵn (JPEG, PNG) trình xem tải về: nhiều ảnh này mà không có DICOM thì không lấy được dữ liệu gốc. */ pictures = 0;
  /** Số byte phần mềm đã tự tải, để hiện tiến độ với file lớn. */ received = 0;
  closed: 'user' | 'done' | null = null; onchange = () => {};
  private window = -1; private tabs = new Set<number>(); private req = new Map<string, Request>(); private worlds = new Map<string, number>(); private parent = new Map<string, Source>(); private seq = 0; private busy = 0; private own = new Set<string>(); private pages = new Set<number>(); private workers = new Set<number>(); private late = new Set<number>();

  static async open(url: string, want?: string): Promise<PacsWindow> {
    const w = new PacsWindow(want), left = Math.min(400, Math.round(screen.availWidth * 0.3));
    chrome.debugger.onEvent.addListener(w.event); chrome.debugger.onDetach.addListener(w.detached); chrome.tabs.onCreated.addListener(w.popup);
    try {
      const make = (box: object) => chrome.windows.create({ url: 'about:blank', focused: true, ...box });
      // Đặt cửa sổ PACS bên phải để vẫn thấy tiến trình ở bảng bên trái; màn hình nhỏ hoặc nhiều màn hình thì để trình duyệt tự đặt.
      const win = await make({ left: ((screen as any).availLeft ?? 0) + left, top: (screen as any).availTop ?? 0, width: screen.availWidth - left, height: screen.availHeight }).catch(() => make({}));
      w.window = win.id; const tab = win.tabs[0].id; await w.attach(tab); await w.goto(url);
    } catch (e) { await w.close(); throw e; }
    return w;
  }
  private constructor(private want?: string) {}
  private gone = new Map<string, Set<() => void> | null>(); // luồng nền: các lệnh đang chờ, hoặc null khi đã đóng
  /** Trình duyệt không bao giờ trả lời lệnh gửi tới một luồng nền vừa đóng, nên phải tự hủy lệnh đang chờ. */
  private send = (t: Source, method: string, params: object = {}): Promise<any> => {
    const call = (): Promise<any> => chrome.debugger.sendCommand(t, method, params), id = t.sessionId; if (!id) return call();
    if (this.gone.get(id) === null) return Promise.reject(new Error('Luồng nền đã đóng.')); const wait = this.gone.get(id) ?? new Set(); this.gone.set(id, wait);
    return new Promise((ok, no) => { const stop = () => no(new Error('Luồng nền đã đóng.')); wait.add(stop); call().then(ok, no).finally(() => wait.delete(stop)); });
  };
  private main = (): Source => ({ tabId: [...this.tabs][0] });
  /** Lỗi khác (ví dụ chứng chỉ tự ký) thì để nguyên trang cảnh báo của trình duyệt cho người dùng tự quyết. */
  private async goto(url: string) { const r = await this.send(this.main(), 'Page.navigate', { url }); if (/NAME_NOT_RESOLVED|CONNECTION|TIMED_OUT|UNREACHABLE|DISCONNECTED/.test(r.errorText ?? '')) throw new Error('Không kết nối được tới máy chủ PACS. Kiểm tra mạng nội bộ hoặc VPN của bệnh viện.'); }
  get working() { return this.busy > 0; }

  private async attach(tabId: number) { await chrome.debugger.attach({ tabId }, '1.3'); this.tabs.add(tabId); await this.listen({ tabId }); }
  private async listen(t: Source) {
    // Theo luồng nền trước, mạng sau: khi đã thấy yêu cầu mở trang thì chắc chắn không lọt luồng nền nào của trang đó.
    await this.send(t, 'Target.setAutoAttach', AUTO).catch(() => {});
    await this.send(t, 'Network.enable', { maxTotalBufferSize: 1_000_000_000, maxResourceBufferSize: 500_000_000 }).catch(() => {});
    await this.send(t, 'Runtime.enable').catch(() => {});
    await this.send(t, 'Runtime.runIfWaitingForDebugger').catch(() => {});
  }
  /** Nhiều cổng PACS mở trình xem ở thẻ mới: theo sang thẻ đó. */
  private popup = (tab: any) => { if (tab.openerTabId !== undefined && this.tabs.has(tab.openerTabId)) this.follow(tab.id).catch(() => {}); };
  /**
   * Thẻ mới có thể đã tải ảnh trước khi kịp gắn vào. Có hai dấu hiệu: không thấy yêu cầu mở trang của nó, hoặc có luồng nền đã chạy từ trước
   * (Chrome đôi khi quên theo dõi luồng nền của thẻ vừa mở, nên phải bật lại rồi xem). Gặp một trong hai thì tải lại thẻ đó.
   */
  private async follow(tabId: number) {
    const t = { tabId }, rest = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
    for (let k = 0; ; k++) { try { await this.attach(tabId); break; } catch (e) { if (k === 20) throw e; await rest(200); } }
    for (let i = 0, again = 0; i < 150 && again < 3 && this.tabs.has(tabId); i++, await rest(100)) {
      const r = await this.send(t, 'Runtime.evaluate', { expression: 'location.href', returnByValue: true }).catch(() => null); if (!/^https?:/.test(r?.result?.value ?? '')) continue;
      if (this.pages.has(tabId)) {
        if (this.workers.has(tabId)) return;
        await this.send(t, 'Target.setAutoAttach', { ...AUTO, autoAttach: false }); await this.send(t, 'Target.setAutoAttach', AUTO); await rest(150); if (!this.late.has(tabId)) return;
      }
      again++; for (const x of [this.pages, this.workers, this.late]) x.delete(tabId); await this.send(t, 'Page.reload'); await rest(300);
    }
  }
  private detached = (s: Source, reason: string) => { if (s.sessionId || !this.tabs.delete(s.tabId)) return; if ((!this.tabs.size || reason === 'canceled_by_user') && !this.closed) { this.closed = 'user'; this.onchange(); } };

  private event = (s: Source, method: string, p: any) => {
    if (!this.tabs.has(s.tabId)) return; const id = `${s.tabId}/${s.sessionId ?? ''}/${p?.requestId}`;
    if (method === 'Target.attachedToTarget') { if (p.targetInfo?.type === 'worker' && !s.sessionId) { this.workers.add(s.tabId); if (!p.waitingForDebugger) this.late.add(s.tabId); } this.parent.set(p.sessionId, s); void this.listen({ tabId: s.tabId, sessionId: p.sessionId }); }
    else if (method === 'Target.detachedFromTarget') { const w = this.gone.get(p.sessionId); this.gone.set(p.sessionId, null); w?.forEach((stop) => stop()); }
    else if (method === 'Runtime.executionContextCreated') { const c = p.context; if (c.auxData?.isDefault) this.worlds.set(`${s.sessionId ?? ''}/${c.auxData.frameId}`, c.id); }
    else if (method === 'Network.requestWillBeSent') { if (p.type === 'Document' && !s.sessionId) this.pages.add(s.tabId); const r: Request = { url: p.request.url, method: p.request.method, headers: p.request.headers ?? {}, type: p.type ?? '', frame: p.frameId, own: this.own.has(p.request.url) }; this.req.set(id, r); this.learn(s, r); }
    else if (method === 'Network.dataReceived') { if (this.req.get(id)?.own) this.received += p.dataLength; }
    else if (method === 'Network.responseReceived') {
      const r = this.req.get(id), mime = String(p.response.mimeType ?? ''); if (!r || r.own) return; if (/^image\/(jpeg|png|webp|gif|bmp)/i.test(mime) && p.response.status === 200) this.pictures++;
      r.keep = p.response.status === 200 && !SKIP_MIME.test(mime) && !/^(Document|Stylesheet|Image|Font|Script|Manifest|Preflight|EventSource|WebSocket)$/.test(p.type ?? '') && /^https?:/.test(r.url);
    } else if (method === 'Network.loadingFinished') { const r = this.req.get(id); this.req.delete(id); if (r?.keep && !(p.encodedDataLength > 0 && p.encodedDataLength < 300)) void this.take(s, p.requestId); }
    else if (method === 'Network.loadingFailed') this.req.delete(id);
  };
  private learn(s: Source, r: Request) {
    if (r.method !== 'GET' || r.type === 'Document' || r.own) return; const d = dicomwebOf(r.url); if (!d || (this.want && d.study !== this.want) || this.web) return;
    this.web = { root: d.root, study: d.study, headers: Object.fromEntries(Object.entries(r.headers).filter(([k]) => !DROP.test(k))), at: s, frame: r.frame }; this.onchange();
  }
  private async take(s: Source, requestId: string) {
    this.busy++;
    try { const r = await this.send(s, 'Network.getResponseBody', { requestId }); if (r.base64Encoded) this.add(unbase64(r.body)); } catch { /* trình duyệt đã bỏ phản hồi này khỏi bộ nhớ đệm */ } finally { this.busy--; this.onchange(); }
  }
  /** Nhận file, bỏ ảnh trùng theo SOP Instance UID. Trả về số file mới. */
  private add(b: Uint8Array) {
    const u = unpack(b); this.zip.push(...u.zip);
    for (const d of u.dicom) { let id = ''; try { const ds = dicomParser.parseDicom(d, { untilTag: 'x7fe00010' }); if (ds.elements.x7fe00010) id = ds.string('x00080018') ?? `#${this.dicom.size}`; } catch { /* file cụt */ } if (id && !this.dicom.has(id)) this.dicom.set(id, d.slice()); }
  }

  /** Tải thêm ngay từ trong trang PACS, nên có sẵn phiên đăng nhập và không vướng chặn chéo tên miền. */
  fetcher: Fetcher = async (url, headers) => {
    let at = this.web?.at ?? this.main(), frame = this.web?.frame; const world = () => this.worlds.get(`${at.sessionId ?? ''}/${frame}`), key = `k${++this.seq}`, parts: Uint8Array[] = []; let head: { status: number; type: string } | null = null;
    this.own.add(url); try { for (let i = 0; ; i++) {
      const call = (t: Source, ctx?: number) => this.send(t, 'Runtime.evaluate', { expression: `(${PULL})(${i ? 'null' : JSON.stringify(url)}, ${JSON.stringify(headers)}, "${key}", ${i})`, awaitPromise: true, returnByValue: true, ...(ctx ? { contextId: ctx } : {}) });
      let r: any; try { r = await call(at, world()); } catch (e) { const up = at.sessionId && this.parent.get(at.sessionId); if (i || !up) throw e; at = up; frame = undefined; r = await call(at); } // luồng nền của trình xem đã kết thúc: chuyển sang trang chứa nó
      const v = r.result?.value; if (!v) throw new Error(r.exceptionDetails?.exception?.description ?? 'Cửa sổ PACS không trả lời.'); if (v.error) throw new Error(`Không tải được ảnh từ PACS (${v.error}).`);
      head = v; parts.push(unbase64(v.data)); if (v.last) break;
    } } catch (e) { throw this.closed ? new Error('Cửa sổ PACS đã đóng trước khi lấy được ảnh.') : e; } finally { this.own.delete(url); }
    const body = parts.length === 1 ? parts[0] : new Uint8Array(parts.reduce((a, b) => a + b.length, 0)); if (parts.length > 1) { let o = 0; for (const x of parts) { body.set(x, o); o += x.length; } }
    return { status: head!.status, type: head!.type, body } satisfies Reply;
  };

  async close() {
    this.closed ??= 'done'; chrome.debugger.onEvent.removeListener(this.event); chrome.debugger.onDetach.removeListener(this.detached); chrome.tabs.onCreated.removeListener(this.popup);
    for (const tabId of this.tabs) await chrome.debugger.detach({ tabId }).catch(() => {}); this.tabs.clear(); if (this.window >= 0) await chrome.windows.remove(this.window).catch(() => {});
  }
}
