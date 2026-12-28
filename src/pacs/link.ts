/** Nhận dạng đường link PACS người dùng dán vào. */
export interface PacsLink {
  url: string;
  /** file: trỏ thẳng tới DICOM hoặc .zip. dicomweb: địa chỉ chuẩn WADO-RS. page: trang xem ảnh, phải mở ra mới biết ảnh nằm ở đâu. */
  kind: 'file' | 'dicomweb' | 'page';
  root?: string; study?: string; series?: string;
  /** Các địa chỉ tải thẳng để thử lần lượt (kind = file). */ files?: string[];
}
const UID = '[0-9]+(?:\\.[0-9]+){3,}', ORTHANC = /[0-9a-f]{8}(?:-[0-9a-f]{8}){4}/i;
const PRIVATE = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i;
export const isUid = (s: string) => s.length <= 64 && new RegExp(`^${UID}$`).test(s);

/** UID ca chụp ghi trong tham số của link, ví dụ ?StudyInstanceUIDs=1.2.3 (OHIF) hay &studyUID= (WADO-URI). */
export function studyInQuery(url: string): string | undefined {
  let s = url; try { s = decodeURIComponent(url); } catch { /* giữ nguyên */ }
  const m = new RegExp(`(?:study(?:_?instance)?_?uids?|study)=(${UID})`, 'i').exec(s); return m && isUid(m[1]) ? m[1] : undefined;
}
/** Tách gốc DICOMweb và UID ca chụp từ một địa chỉ WADO-RS hoặc QIDO-RS. */
export function dicomwebOf(url: string): { root: string; study: string; series?: string } | null {
  const m = new RegExp(`^(https?://[^?#]*?)/studies/(${UID})(?:/series/(${UID}))?(?=[/?#]|$)`, 'i').exec(url);
  if (m && isUid(m[2])) return { root: m[1], study: m[2], series: m[3] };
  const q = /^(https?:\/\/[^?#]*?)\/(?:studies|series|instances)\?/i.exec(url), study = q && studyInQuery(url); return study ? { root: q![1], study } : null;
}
export function parseLink(text: string): PacsLink {
  let s = text.trim().replace(/^[<"'“]+|[>"'”]+$/g, ''); const found = /https?:\/\/[^\s<>"']+/i.exec(s);
  if (found) s = found[0];
  else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /\s/.test(s) || !/^[\w.-]+(:\d+)?(\/|\?|$)/.test(s) || !/[.:]/.test(s.split(/[/?]/)[0])) throw new Error('Đây không phải đường link web. Link PACS bắt đầu bằng http:// hoặc https://.');
  else s = `${PRIVATE.test(s) ? 'http' : 'https'}://${s}`;
  let u: URL; try { u = new URL(s); } catch { throw new Error('Đường link bị sai hoặc thiếu ký tự. Hãy chép lại từ thanh địa chỉ.'); }
  const url = u.href, study = studyInQuery(url);
  if (/\.(zip|dcm|ima)$/i.test(u.pathname) || /requestType=WADO(&|$)/i.test(u.search) || /\/archive$/i.test(u.pathname)) return { url, kind: 'file', study, files: [url] };
  // Máy chủ Orthanc: mã ca hoặc mã chuỗi ảnh nằm trong link, tải được cả gói .zip.
  const o = ORTHANC.exec(url), app = /^(.*?)\/(?:app|ui|web-viewer|osimis-viewer|orthanc-explorer-2)\//i.exec(u.origin + u.pathname);
  if (o && app) { const k = /series[^=]*=/i.test(url) ? ['series', 'studies'] : ['studies', 'series']; return { url, kind: 'file', files: k.map((x) => `${app[1]}/${x}/${o[0]}/archive`) }; }
  const w = dicomwebOf(url); if (w && !/\/(viewer|view|ui|app)$/i.test(w.root)) return { url, kind: 'dicomweb', ...w };
  return { url, kind: 'page', study: study ?? w?.study };
}
