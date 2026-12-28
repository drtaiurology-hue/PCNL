import { jsPDF } from 'jspdf';
import regular from '../assets/Regular.ttf?inline';
import bold from '../assets/SemiBold.ttf?inline';
import type { StudyMeta, Vec3 } from '../core/types';

export interface ReportData {
  meta: StudyMeta; anonymous: boolean; supine: boolean; side: string | null; spacing: Vec3; note: string;
  stones: string[][] | null; total: string[] | null; excluded?: string;
  plan: { skin: [string, string][]; needle: [string, string][]; alerts: string[]; checks: [string, boolean][] } | null;
  shift: { rows: string[][]; miss: number; values: { cranial: number; ventral: number; medial: number }; source: string; error: string } | null;
  images: { title: string; data: string }[]; organs: boolean; score: [string, string][]; posture: { roll: number; pitch: number } | null;
}
const vn = (d: string) => d.replace(/^(\d{4})(\d\d)(\d\d)$/, '$3/$2/$1');
const n = (v: number, d = 1) => v.toLocaleString('vi-VN', { maximumFractionDigits: d });

export function buildReport(r: ReportData): Blob {
  const d = new jsPDF({ unit: 'mm', format: 'a4', compress: true }), L = 16, R = 194, W = R - L, B = 280; let y = 18;
  for (const [f, w] of [[regular, 'normal'], [bold, 'bold']] as const) { d.addFileToVFS(`${w}.ttf`, f.slice(f.indexOf(',') + 1)); d.addFont(`${w}.ttf`, 'BVP', w); }
  const font = (s: number, w: 'normal' | 'bold' = 'normal', c: [number, number, number] = [16, 33, 31]) => { d.setFont('BVP', w); d.setFontSize(s); d.setTextColor(...c); };
  const need = (h: number) => { if (y + h > B) { d.addPage(); y = 18; } };
  const para = (t: string, s = 9.5, w: 'normal' | 'bold' = 'normal', c?: [number, number, number], x = L, width = W) => { font(s, w, c); for (const l of d.splitTextToSize(t, width) as string[]) { need(s * 0.5); d.text(l, x, y); y += s * 0.48; } };
  const head = (t: string) => { need(16); y += 4; font(12.5, 'bold', [10, 90, 82]); d.text(t, L, y); y += 5.5; };
  const pairs = (rows: [string, string][], x: number, w: number, y0: number) => { let yy = y0; for (const [k, v] of rows) { font(9, 'normal', [72, 96, 92]); if (k) d.text(k, x, yy); font(9, 'bold'); d.text(v, x + w, yy, { align: 'right' }); d.setDrawColor(213, 224, 221); d.setLineWidth(0.15); d.line(x, yy + 1.6, x + w, yy + 1.6); yy += 5.6; } return yy; };

  font(17, 'bold'); d.text('Kế hoạch đường vào tán sỏi thận qua da', L, y); y += 6.5;
  para('Tư thế mổ: nằm sấp.' + (r.side ? ` Thận ${r.side}.` : ''), 10.5); y += 1.5;
  const m = r.meta, who = m.synthetic ? 'Ca mẫu mô phỏng, không phải bệnh nhân thật' : r.anonymous ? 'Đã ẩn danh' : [m.patientName || 'Không ghi họ tên', m.patientId && `mã ${m.patientId}`, m.birthDate && `sinh ${vn(m.birthDate)}`].filter(Boolean).join(', ');
  para(`Bệnh nhân: ${who}`, 10, 'bold'); y += 0.8;
  para(`Phim: ${m.seriesDescription || 'không ghi tên series'}${m.studyDate && !r.anonymous ? `, chụp ngày ${vn(m.studyDate)}` : ''}. Điểm ảnh ${n(r.spacing[0], 2)} × ${n(r.spacing[1], 2)} mm, khoảng cách lát ${n(r.spacing[2], 2)} mm.`, 9.5);
  if (r.supine) { y += 1.5; font(9.5, 'bold'); const t = d.splitTextToSize('CT chụp nằm ngửa. Mọi vị trí và góc dưới đây là ƯỚC TÍNH, vì thận và da dịch chuyển khi bệnh nhân nằm sấp. Phải xác định lại bằng C-arm hoặc siêu âm trước khi chọc.', W - 8) as string[]; d.setFillColor(255, 238, 221); d.rect(L, y, W, t.length * 4.6 + 4, 'F'); font(9.5, 'bold', [138, 61, 0]); d.text(t, L + 4, y + 5); y += t.length * 4.6 + 7; }

  if (r.stones) {
    head('Sỏi');
    const cols = ['Viên', 'Thể tích (mm³)', 'Dài × rộng (mm)', 'HU trung bình', 'Ngưỡng biên (HU)'], X = [L, 70, 114, 150, R];
    const row = (c: string[], w: 'normal' | 'bold', s = 9) => { need(6); font(s, w); c.forEach((t, i) => d.text(t, X[i], y, { align: i ? 'right' : 'left' })); y += 1.6; d.setDrawColor(213, 224, 221); d.setLineWidth(0.15); d.line(L, y, R, y); y += 4; };
    row(cols, 'normal', 8.5); r.stones.forEach((s) => row(s, 'normal')); if (r.total) row(r.total, 'bold');
    if (!r.stones.length) para('Không có viên nào được tính là sỏi.');
    if (r.excluded) { y += 1.5; para(r.excluded, 8.5); }
    if (r.score.length) { y += 1; para(`Điểm S.T.O.N.E. ${r.score[0][0].replace('Tổng, ', '')}: ${r.score[0][1]} [5]. ${r.score.slice(1).map(([k, v]) => `${k}: ${v}`).join('; ')}.`, 9); }
  }
  if (r.plan) {
    need(62); const y0 = y + 4; font(12.5, 'bold', [10, 90, 82]); d.text('Điểm vào trên da', L, y0); d.text('Hướng kim', L + 84, y0);
    const gaps = r.plan.needle.filter(([k]) => k.startsWith('Cách ')), dir = r.plan.needle.filter(([k]) => !k.startsWith('Cách ')), y1 = pairs(r.plan.skin, L, 74, y0 + 6) + 3;
    font(12.5, 'bold', [10, 90, 82]); d.text('Khoảng cách từ kim', L, y1); y = Math.max(pairs(gaps, L, 74, y1 + 6), pairs(dir, L + 84, W - 84, y0 + 6));
    if (r.posture) { y += 1; para(`Đã chỉnh theo tư thế thân trên bàn: bên thận cao hơn ${n(r.posture.roll)}°, phía đầu cao hơn ${n(r.posture.pitch)}° so với lúc chụp CT.`, 9, 'bold'); }
    if (r.plan.alerts.length) { y += 1; for (const a of r.plan.alerts) para('• ' + a, 9, 'normal', [138, 61, 0]); }
  }
  if (r.shift) {
    head('Nếu thận dịch chuyển khi nằm sấp');
    para(`Giả định đài dịch ${n(r.shift.values.cranial)} mm lên đầu, ${n(r.shift.values.ventral)} mm ra trước, ${n(r.shift.values.medial)} mm vào trong, giữ nguyên điểm vào da. ${r.shift.source}`, 9); y += 2;
    for (const [i, c] of [['', 'Theo phim', 'Sau dịch chuyển'], ...r.shift.rows].entries()) { need(6); font(9, i ? 'normal' : 'bold'); d.text(c[0], L, y); d.text(c[1], 105, y, { align: 'right' }); d.text(c[2], 160, y, { align: 'right' }); y += 5; }
    para(`Nếu giữ nguyên góc theo phim, mũi kim sẽ cách đài ${n(r.shift.miss, 0)} mm.`, 9, 'bold'); para(r.shift.error, 9);
  }
  if (r.plan) {
    need(30); head('Kiểm tra của phẫu thuật viên trên lát dọc kim');
    para(r.organs ? 'Cơ quan được nhận diện bằng mô hình học máy (TotalSegmentator [4]) và có thể sai, nhất là ruột không có hơi và ngách màng phổi.' : 'Chưa nhận diện cơ quan: phần mềm không thấy được đại tràng không có hơi, gan, lách và ngách màng phổi.', 9); y += 1.5;
    need(12); r.plan.checks.forEach(([k, ok], i) => { // hai cột, giữ chung một trang
      const x = L + (i % 2) * (W / 2); d.setDrawColor(72, 96, 92); d.setLineWidth(0.3); d.rect(x, y - 3, 3.4, 3.4); if (ok) { d.line(x + 0.6, y - 1.4, x + 1.5, y - 0.4); d.line(x + 1.5, y - 0.4, x + 3, y - 2.6); }
      font(9); d.text(`${k}: ${ok ? 'đã xem, không nằm trên đường kim' : 'CHƯA KIỂM TRA'}`, x + 5.5, y); if (i % 2 || i === r.plan!.checks.length - 1) y += 5.5;
    });
  }
  if (r.images.length) {
    const w = (W - 6) / 2, h = w / 1.2; need(h + 14); if (y > 20) y += 5;
    r.images.forEach((im, i) => { if (i % 2 === 0) { if (i) y += h + 9; need(h + 8); } const x = L + (i % 2) * (w + 6); font(9, 'bold'); d.text(im.title, x, y); d.addImage(im.data, 'JPEG', x, y + 2, w, h); });
    y += h + 6;
  }
  if (r.note) { head('Ghi chú'); para(r.note); }
  need(30); y += 6; font(9.5); d.text('Phẫu thuật viên (ký, ghi rõ họ tên)', L, y); d.text('Ngày', 130, y); y += 18; d.setDrawColor(72, 96, 92); d.line(L, y, 100, y); d.line(130, y, R, y); y += 6;
  head('Phương pháp và tài liệu');
  para(`Biên sỏi đặt ở 50 % đậm độ của từng viên [1]. Góc ngang là góc của hình chiếu kim trên mặt phẳng ngang so với phương thẳng đứng. Góc đầu–chân là góc giữa kim và mặt phẳng ngang của cơ thể. ${r.posture ? 'Góc đã chỉnh theo tư thế thân ghi ở trên.' : 'Góc tính với bàn nằm ngang và tư thế thân giống lúc chụp CT; thân xoay thì góc ngang lệch theo, vùng thắt lưng gập hoặc ưỡn khác đi thì góc đầu–chân lệch theo.'} Góc C-arm tính cho máy di động đứng ngang bàn, cung C nghiêng trước rồi mới xoay. Dung sai góc là độ lệch hướng lớn nhất mà đường kim vẫn trong giới hạn an toàn. Ảnh C-arm được dựng từ phim CT. Công cụ hỗ trợ lập kế hoạch, chưa được thẩm định lâm sàng.`, 8.5); y += 1.5;
  for (const t of ['[1] Demehri S, et al. Radiology 2011;258(3):915–922. doi:10.1148/radiol.10100333', '[2] Deshmukh A, et al. J Endourol 2022;36(1):124–131. doi:10.1089/end.2021.0217', '[3] Sampaio FJ, et al. J Urol 1992;148(6):1769–1773. doi:10.1016/s0022-5347(17)37024-6 (chọc qua đáy đài)', '[4] Wasserthal J, et al. Radiol Artif Intell 2023;5(5):e230024. doi:10.1148/ryai.230024', '[5] Okhunov Z, et al. Urology 2013;81(6):1154–1159. doi:10.1016/j.urology.2012.10.083', '[6] Munver R, et al. J Urol 2001;166(4):1242–1246. PMID 11547050 (biến chứng khi chọc trên sườn)']) para(t, 8);
  const pages = d.getNumberOfPages(), t = new Date().toLocaleString('vi-VN');
  for (let i = 1; i <= pages; i++) { d.setPage(i); font(8, 'normal', [72, 96, 92]); d.text(`${m.synthetic ? 'Ca mẫu mô phỏng. ' : ''}Tạo lúc ${t}`, L, 290); d.text(`Trang ${i}/${pages}`, R, 290, { align: 'right' }); }
  return d.output('blob');
}
