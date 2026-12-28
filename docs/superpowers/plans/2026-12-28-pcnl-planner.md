# PCNL Planner Implementation Plan

> **For agentic workers:** executed natively in-session with superpowers:executing-plans.

**Goal:** Ứng dụng web một file: nạp CT DICOM, đếm/đo sỏi, dựng 3D, tính điểm vào da, góc, độ sâu kim cho PCNL nằm sấp.

**Architecture:** `src/core` là hàm thuần (không DOM), kiểm thử bằng vitest trong Node. `src/ui` vẽ canvas 2D, three.js và quy trình 5 bước.
Mọi tọa độ là mm trong hệ bệnh nhân LPS (x+ trái, y+ sau, z+ đầu); tư thế sấp chỉ là cách hiển thị, vì góc định nghĩa theo cơ thể.

**Tech Stack:** TypeScript, Vite + vite-plugin-singlefile, three, dicom-parser, fflate, jpeg-lossless-decoder-js, codec asm.js của Cornerstone, jsPDF, vitest, Playwright.

**Spec:** docs/superpowers/specs/2026-12-28-pcnl-planner-design.md

## Global Constraints
- Không gửi dữ liệu ra mạng; không tải tài nguyên ngoài khi chạy.
- Giao diện và báo cáo tiếng Việt, thuật ngữ y khoa. Kết quả từ phim ngửa luôn ghi "ước tính".
- Ngưỡng tách sỏi 50 % đậm độ từng viên; cảnh báo lát cắt > 1 mm; từ chối nghiêng > 2° hoặc thiếu lát.
- Dịch chuyển mặc định: thận phải +16,8 mm lên đầu; thận trái +7,5 mm ra trước.

## Review Focus
1. Phim HFP/FFS hoặc lát xếp ngược: bên phải/trái và đầu/chân phải đúng (Task 1).
2. Một series chứa hai thì chụp trùng vị trí lát: phải tách, không trộn (Task 1).
3. Hai viên sỏi sát nhau, một viên nhạt cạnh viên đậm: đếm đủ hai (Task 2).
4. Sườn/đốt sống trong vùng khoanh: không tự tính là sỏi (Task 2).
5. Không có đường đâm hợp lệ, hoặc da nằm ngoài trường chụp: báo rõ, không trả số (Task 3).

### Task 1: DICOM → Volume
Files: `src/core/{types,dicom,codecs,volume,phantom,dicomwrite}.ts`, `tests/dicom.test.ts`
Produces: `Volume{data:Int16Array;dims;spacing;origin;meta}`, `parseHeader(buf)`, `groupSeries(headers)`, `buildVolume(series, onProgress)`, `makePhantom(opts)`, `writeDicom(volume, opts)`
- [ ] Test: ghi phantom ra DICOM với IOP HFS và HFP, lát xáo trộn → đọc lại trùng giá trị và tọa độ LPS từng điểm mốc
- [ ] Test: thiếu lát → lỗi "Thiếu lát cắt"; trùng vị trí → tách hai nhóm theo AcquisitionNumber; IOP đứng ngang → từ chối
- [ ] Cài đặt, chạy test, commit

### Task 2: Sỏi
Files: `src/core/{stones,mesh}.ts`, `tests/stones.test.ts`
Produces: `segmentStones(vol, box, opts): Stone[]`, `Stone{id,voxels,volume,maxDiameter,meanHU,refHU,threshold,touchesEdge,centroid,bbox}`, `marchingCubes(field,dims,iso)`
- [ ] Test: cầu 4–20 mm (HU 400–1400, PSF + nhiễu): sai số thể tích ≤ 10 % với đường kính ≥ 6 mm, đường kính sai ≤ 1 mm
- [ ] Test: hai viên cách 1,5 mm khác đậm độ → đếm 2; sườn xuyên vùng khoanh → `touchesEdge`
- [ ] Cài đặt, chạy test, commit

### Task 3: Giải phẫu và đường đâm
Files: `src/core/{anatomy,path}.ts`, `tests/path.test.ts`
Produces: `buildAnatomy(vol, stones, target)`, `needleGeometry(entry,target,side,mid)`, `suggestPaths(anat,target,side,opts)`, `traceToSkin(...)`, `shiftScenario(...)`
- [ ] Test: hình trụ da bán kính biết trước → độ sâu sai ≤ 1 mm; góc 30°/−10° dựng sẵn → tính lại đúng ≤ 0,1°
- [ ] Test: đối xứng phải/trái; đường qua sườn hoặc phổi bị loại; không có đường → mảng rỗng kèm lý do; da ngoài trường chụp → lỗi
- [ ] Test: kịch bản dịch chuyển 16,8 mm lên đầu cho kết quả lượng giác tính tay
- [ ] Cài đặt, chạy test, commit

### Task 4: Giao diện
Files: `index.html`, `src/ui/{main,state,slice,scene,style}.*`
- [ ] Quy trình 5 bước, 3 mặt phẳng + 3D, vùng khoanh kéo được, bảng sỏi, danh sách đường, chỉnh tay, lát dọc kim xoay quanh kim, ca mẫu mô phỏng
- [ ] Playwright: chạy hết quy trình trên ca mẫu và trên CT thật; ảnh chụp màn hình máy tính và điện thoại

### Task 5: Báo cáo PDF, đóng gói, kiểm định
Files: `src/core/report.ts`, `scripts/validate.mjs`, `docs/VALIDATION.md`, `README.md`
- [ ] PDF có chữ Việt, ảnh, số đo, cảnh báo, ô ký xác nhận
- [ ] Kiểm định CT thật cặp ngửa/sấp (IDC, ct_colonography) với sỏi cấy số
- [ ] Đóng gói một file, commit
