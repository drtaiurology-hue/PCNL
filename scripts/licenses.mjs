// Gom giấy phép của mọi phần dùng lại vào extension/GIAY-PHEP.txt (đi kèm gói tiện ích). Chạy: node scripts/licenses.mjs
import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
const list = () => { try { return execSync('npm ls --omit=dev --all --parseable', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return e.stdout; } };
const names = [...new Set(list().split('\n').filter((l) => l.includes('node_modules/')).map((l) => l.split('node_modules/').pop()))].filter((n) => !/^(@types\/|@rollup\/|undici-types)/.test(n) && existsSync(`node_modules/${n}/package.json`)).sort();
const own = { 'onnxruntime-web': ['onnxruntime'], 'onnxruntime-common': ['onnxruntime'], '@cornerstonejs/codec-openjpeg': ['cornerstone-codecs', 'openjpeg'], '@cornerstonejs/codec-charls': ['cornerstone-codecs', 'charls'] };
const part = (title, text) => `${'='.repeat(78)}\n${title}\n${'='.repeat(78)}\n${text.trim()}\n`, read = (f) => readFileSync(f, 'utf8'), missing = [];
const out = [
  'GIẤY PHÉP CỦA CÁC PHẦN DÙNG LẠI TRONG "KẾ HOẠCH ĐƯỜNG VÀO PCNL"\n',
  part('Mô hình TotalSegmentator, nhiệm vụ "total", bản 3 mm (ai-model.bin)\nhttps://github.com/wasserth/TotalSegmentator\nĐã thay đổi so với bản gốc: chuyển sang ONNX và lượng tử hóa 8 bit.', read('model/TotalSegmentator-LICENSE.txt')),
  part('Phông chữ Be Vietnam Pro', read('licenses/bevietnampro.txt')),
  ...names.map((n) => {
    const d = `node_modules/${n}/`, j = JSON.parse(read(`${d}package.json`)), files = readdirSync(d).filter((f) => /^(licen[cs]e|copying|notice|feel-free)/i.test(f));
    const text = own[n]?.map((f) => read(`licenses/${f}.txt`)) ?? files.map((f) => read(d + f)); if (!text.length) missing.push(n);
    const who = typeof j.author === 'string' ? j.author : j.author?.name; return part(`${n} ${j.version} (${j.license})`, text.join('\n\n') || `Giấy phép: ${j.license}. Tác giả: ${who ?? 'xem kho mã'}. ${j.homepage ?? j.repository?.url ?? ''}`);
  }),
];
writeFileSync('extension/GIAY-PHEP.txt', out.join('\n')); console.log(names.length, 'gói; chỉ ghi tên giấy phép, không có toàn văn:', missing.join(', ') || 'không');
