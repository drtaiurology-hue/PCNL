# Kế hoạch đường vào PCNL

Trang web đọc CT sỏi thận, đếm sỏi, đo thể tích, dựng 3D, tính điểm vào da và góc đâm kim cho tán sỏi thận qua da nằm sấp. Phim được xử lý trong trình duyệt, không gửi đi đâu.

**Công cụ hỗ trợ lập kế hoạch, chưa được thẩm định lâm sàng.** Kết quả kiểm định và giới hạn: [docs/VALIDATION.md](docs/VALIDATION.md).

## Dùng ngay

Mở https://drtaiurology-hue.github.io/PCNL/, kéo thả thư mục DICOM hoặc file .zip vào. Không cần cài đặt.

## Tiện ích lấy phim từ PACS (tùy chọn)

Tải [pcnl-tien-ich-pacs.zip](https://drtaiurology-hue.github.io/PCNL/pcnl-tien-ich-pacs.zip) (15 MB), giải nén rồi làm theo `HUONG-DAN-CAI.txt`. Dùng cho Chrome, Edge, Cốc Cốc trên máy tính.

## Chạy từ mã nguồn

```
npm install
npm run dev         # chạy khi phát triển
npm test
npm run build       # dist/index.html: một file, mở được không cần mạng
npm run build:ext   # dist-ext/: tiện ích Chrome, Edge, Cốc Cốc; bản duy nhất lấy phim được từ link PACS
npm run zip:ext     # đóng gói lại pcnl-tien-ich-pacs.zip
npm run web         # dựng lại trang GitHub Pages: index.html, ai-model.bin, ai-wasm.bin ở thư mục gốc
```

## Chức năng

- Nhận diện 24 nhóm cơ quan bằng TotalSegmentator bản 3 mm, chạy trong trình duyệt (`src/core/organs.ts`).
- Tìm sỏi ở hai thận, thể tích, dài × rộng, HU, điểm S.T.O.N.E. (`src/core/stones.ts`, `src/core/score.ts`).
- Tìm đường kim tránh xương, phổi, ruột, gan, lách, mạch máu lớn; bản đồ góc và dung sai (`src/core/path.ts`).
- Hình C-arm mô phỏng từ CT và góc máy ngắm dọc kim (`src/ui/drr.ts`, `src/core/carm.ts`).
- Chỉnh góc theo độ xoay và độ nghiêng của thân trên bàn mổ; tự phát hiện phim ghi sai tư thế (`src/core/orient.ts`).
- Báo cáo PDF, bảng sỏi CSV, mô hình sỏi STL, file kế hoạch JSON.

## Lấy phim từ link PACS

Trình duyệt cấm trang web đọc dữ liệu của trang khác, nên phần này chạy trong bản tiện ích. Tiện ích mở link trong một cửa sổ thật, dùng phiên đăng nhập của người dùng, rồi:

1. Link tải thẳng (`.zip`, `.dcm`, WADO-URI, DICOMweb, Orthanc): tải ngay.
2. Trình xem dùng chuẩn DICOMweb: tự nhận ra máy chủ từ các yêu cầu của trình xem, liệt kê chuỗi CT, tải đủ từng ảnh. Máy chủ không cho tải nguyên file thì ghép DICOM từ siêu dữ liệu và điểm ảnh. Thiếu một ảnh cũng báo lỗi.
3. Trình xem khác có tải DICOM về máy: ghi lại ảnh khi trình xem tải, người dùng cuộn hết chuỗi rồi bấm Mở phim. Cách này không biết chắc đã đủ ảnh ở hai đầu chuỗi.

Trình xem chỉ gửi ảnh dựng sẵn (JPEG, PNG) thì không lấy được HU: cần nút Tải xuống hoặc Export DICOM của PACS.

Tiện ích xin quyền `debugger` để đọc phản hồi mạng, và chỉ gắn vào cửa sổ PACS do nó mở. Không dữ liệu nào được gửi tới máy chủ khác. Chuẩn tham chiếu: DICOM PS3.18 Web Services, https://dicom.nema.org/medical/dicom/current/output/html/part18.html

## Quy ước góc

- Góc ngang: hình chiếu kim trên mặt phẳng ngang so với phương thẳng đứng. "Vào trong" là mũi kim hướng về cột sống.
- Góc đầu–chân: giữa kim và mặt phẳng ngang của cơ thể. "Lên đầu" là mũi kim hướng lên đầu.
- Góc tính với bàn nằm ngang và tư thế thân giống lúc chụp CT, trừ khi nhập độ xoay và độ nghiêng của thân.

## Giấy phép của phần dùng lại

| Thành phần | Giấy phép |
|---|---|
| Mô hình TotalSegmentator `total`, bản 3 mm (`model/`, đã đổi sang ONNX và lượng tử hóa 8 bit) | Apache 2.0, xem `model/TotalSegmentator-LICENSE.txt` |
| onnxruntime-web, three.js, dicom-parser, fflate, jsPDF, jpeg-lossless-decoder-js, codec-charls, codec-openjpeg | MIT |
| Phông Be Vietnam Pro | OFL 1.1 |

Ý tưởng bản đồ hướng chọc lấy từ [PercutaneousApproachAnalysis](https://github.com/SNRLab/PercutaneousApproachAnalysis) của 3D Slicer; không dùng lại mã.

Toàn văn giấy phép đi kèm gói tiện ích: `extension/GIAY-PHEP.txt`, tạo lại bằng `node scripts/licenses.mjs`.

## Tài liệu

1. Demehri S, et al. Radiology 2011;258(3):915–922. doi:10.1148/radiol.10100333
2. Deshmukh A, et al. J Endourol 2022;36(1):124–131. doi:10.1089/end.2021.0217
3. Sampaio FJ, et al. J Urol 1992;148(6):1769–1773. doi:10.1016/s0022-5347(17)37024-6
4. Wasserthal J, et al. Radiol Artif Intell 2023;5(5):e230024. doi:10.1148/ryai.230024
5. Okhunov Z, et al. Urology 2013;81(6):1154–1159. doi:10.1016/j.urology.2012.10.083
6. Munver R, et al. J Urol 2001;166(4):1242–1246. PMID 11547050
7. Hur KJ, et al. Urolithiasis 2021;49(6):585–590. doi:10.1007/s00240-021-01272-4
8. Isensee F, et al. Nat Methods 2021;18(2):203–211. doi:10.1038/s41592-020-01008-z
