# Kiểm định kỹ thuật

Đây là kiểm định kỹ thuật bằng máy, **chưa phải thẩm định lâm sàng**. Chưa có bác sĩ chẩn đoán hình ảnh hay phẫu thuật viên nào đọc lại kết quả, và chưa đường kim nào được đối chiếu với đường chọc thật.

## Dữ liệu

| Dữ liệu | Dùng để |
|---|---|
| CT COLONOGRAPHY (TCIA, CC BY 3.0, doi:10.7937/K9/TCIA.2015.NWTESAY1): 100 người, mỗi người một phim ngửa và một phim sấp, không tiêm thuốc, lát 0,8–1,0 mm. Thêm 25 người để thử độc lập | Tìm sỏi, độ nhạy, thể tích, dịch chuyển từ ngửa sang sấp |
| 49 phim có nhãn cơ quan của TotalSegmentator (CC BY 4.0, bản đóng gói lại `YongchengYAO/TotalSegmentator-CT-Lite`) | Độ chính xác nhận diện cơ quan |
| Mô hình số ổ bụng và sỏi mô phỏng tự dựng | Công thức hình học, sỏi đậm độ không đều |

- Người trong bộ CT COLONOGRAPHY đi tầm soát ung thư đại tràng: ruột bơm khí, có thuốc cản quang uống, không được chọn vì sỏi thận.
- 49 phim của TotalSegmentator có thể trùng dữ liệu huấn luyện của chính mô hình, nên số liệu nhận diện cơ quan có thể đẹp hơn thực tế.

## 1. Sỏi thật trên 100 người

199 phim (1 phim sấp thiếu lát nên bị từ chối đúng). Người viết phần mềm xem lại từng cấu trúc trên ảnh, không có bác sĩ chẩn đoán hình ảnh đọc độc lập.

- Phần mềm đếm 38 cấu trúc. 35 cấu trúc là sỏi của 12 người; 3 cấu trúc nhầm: vôi hóa động mạch thận (1 người, cả hai phim) và một hạt thuốc cản quang trong ruột.
- 18 viên khác nhau, 17 viên được thấy ở cả hai phim. Viên còn lại 11 mm³ chỉ thấy ở phim ngửa.
- Bản trước đếm nhầm thêm 9 cấu trúc: sụn sườn vôi hóa, thuốc cản quang trong ruột. Quy tắc mới: cấu trúc nhô ra khỏi thận ở phía ngoài, trước hoặc sau thì để nghi ngờ, không tính. Sỏi trong đài luôn được nhu mô bọc, chỉ sỏi bể thận nhô ra và nhô về phía rốn thận.
- Cùng viên sỏi ở hai phim: viên 20 mm đo được 834 và 706 mm³ (lệch 17 %); viên 9 mm đo được 79 và 67 mm³. Các viên nhỏ hơn 20 mm³ lệch nhau 0–5 mm³.

**Thử trên 25 người mới**, không dùng khi sửa quy tắc (50 phim): phần mềm đếm 2 cấu trúc, cả hai đều thấy ở cả hai phim.

- Một viên sỏi 10 và 11 mm³.
- Một mảng vôi dẹt trong nhu mô thận, 65 mm³ ở cả hai phim, 270–294 HU. Không chắc là sỏi hay vôi hóa nhu mô.
- Không đếm nhầm ruột, xương sườn hay sụn sườn. Quy tắc mới không phải dùng tới ở nhóm này, nên hiệu quả của riêng quy tắc đó chưa được chứng minh trên dữ liệu độc lập.

Phần mềm không phân biệt được sỏi với vôi hóa mạch máu hoặc vôi hóa nhu mô nằm trong vùng thận. Phải xem từng viên trên ảnh.

## 2. Độ nhạy và sai số thể tích

999 viên sỏi cầu cấy vào vùng thận trên phim ngửa của 100 người, làm mờ như máy CT, giữ nguyên nhiễu của phim. Tỉ lệ tự tìm thấy, và sai số thể tích trung bình ± độ lệch chuẩn:

| Đường kính | 400 HU | 700 HU | 1100 HU |
|---|---|---|---|
| 3 mm | 38/67; +2 ± 16 % | 63/66; −2 ± 13 % | 67/67; −9 ± 8 % |
| 4 mm | 64/66; −10 ± 14 % | 67/68; −13 ± 8 % | 66/66; −15 ± 5 % |
| 5 mm | 65/66; −8 ± 10 % | 63/66; −11 ± 5 % | 64/68; −12 ± 3 % |
| 6 mm | 31/34; −4 ± 8 % | 33/33; −7 ± 3 % | 32/33; −8 ± 2 % |
| 8 mm | 66/67; −3 ± 5 % | 65/67; −5 ± 3 % | 65/65; −4 ± 2 % |
| 12 mm | 33/33; −3 ± 3 % | 32/34; −2 ± 2 % | 31/33; −2 ± 1 % |

- Từ 4 mm trở lên: thấy 777/799 viên (97 %). 13 viên nữa hiện ở mục cần xem lại vì sát ruột hoặc nhô ra mép ngoài thận. Sát ruột trong vòng 3 mm thì chỉ đếm được 3/11.
- Trong 9 viên ≥ 4 mm không hiện ra ở đâu, 5 viên thuộc một người mà mô hình nhận nhầm đoạn ruột chứa thuốc cản quang thành thận. Phần mềm nay cảnh báo khi vùng thận có đậm độ trung vị trên 60 HU. Trên 100 phim ngửa không tiêm thuốc, trung vị là 14–42 HU, trừ đúng ca này (560 HU).
- **Sỏi lõi đặc, vỏ nhạt bị đo thiếu.** Trên sỏi mô phỏng 20 × 11 mm, lõi 1400 HU và vỏ 500 HU: vỏ dày 2 mm thiếu 11–24 %, vỏ dày 1 mm thiếu 30 %. Sỏi đều, hoặc nửa đặc nửa nhạt (600 HU), chỉ sai 2–3 %. Nguyên nhân là ngưỡng 50 % tính theo đậm độ lõi. Đã thử một cách bù nhưng không phân biệt được vỏ mỏng với độ mờ của máy CT, nên không dùng.

Phép thử trong nhu mô gan của một CT khác (12 vị trí mỗi cỡ, 700 HU): 3 mm +7 %, 4 mm −9 %, 5 mm −6 %, 6 mm −5 %, 8 mm −1 %, 12 mm +1 %.

## 3. Nhận diện cơ quan

So với nhãn vẽ sẵn trên 49 phim, lưới 3 mm:

| Cơ quan | Dice trung bình | Trung vị | Thấp nhất |
|---|---|---|---|
| Thận phải | 0,907 | 0,943 | 0,346 |
| Thận trái | 0,916 | 0,939 | 0,573 |
| Gan | 0,966 | 0,970 | 0,900 |
| Lách | 0,949 | 0,952 | 0,855 |
| Đại tràng | 0,873 | 0,879 | 0,748 |
| Ruột non | 0,851 | 0,868 | 0,556 |
| Phổi phải / trái | 0,951 / 0,950 | 0,967 / 0,963 | 0,751 / 0,573 |
| Xương sườn 12 phải / trái | 0,763 / 0,766 | 0,771 / 0,771 | 0,635 / 0,558 |
| Cột sống thắt lưng | 0,904 | 0,906 | 0,877 |
| Túi mật | 0,757 | 0,863 | 0,000 |

- Đầu xương sườn 12: sai trung vị 2,7 mm, 90 % dưới 8,6 mm; 8/97 mốc sai quá 10 mm, nặng nhất 67 mm.
- Đỉnh mào chậu: sai trung vị 1,3 mm, 90 % dưới 2,9 mm.
- **Thận bị nhận thiếu hoặc nhầm** (Dice dưới 0,8) ở 7/98 thận: nang lớn, tụ máu hoặc dịch quanh thận, u hoặc khối choán chỗ đẩy lệch thận. Phần mềm nhắc khi thận dưới 70 ml, nhưng không phát hiện được hết. Luôn xem vùng tô màu.

## 4. Lập kế hoạch trên phim ngửa, mổ nằm sấp

98 người, 165 thận có đủ hai phim. Trên phim ngửa, phần mềm chọn đường kim vào cực dưới thận. Thận và cột sống được ghép tự động sang phim sấp để biết đài đó thật sự nằm ở đâu, giữ nguyên điểm vào da so với cột sống.

| Cách lập kế hoạch từ phim ngửa | Đường kim cách đài, trung vị (90 % dưới) | Trong 10 mm |
|---|---|---|
| Giữ nguyên góc trên phim ngửa | 28 mm (54) | 11 % |
| Chỉnh theo tư thế thân | 23 mm (45) | 15 % |
| Cộng mức dịch thận của Deshmukh 2022 | 24 mm (48) | 12 % |
| Cộng mức dịch trung bình tự đo (bỏ chính người đang thử) | 22 mm (44) | 13 % |
| Tư thế thân và mức dịch trung bình tự đo | 17 mm (33) | 18 % |
| Tư thế thân và mức dịch thật của từng người | 11 mm (23) | 47 % |

- Dịch chuyển thận so với cột sống, trung bình ± độ lệch chuẩn (mm). Phải: lên đầu 24 ± 13, ra trước 0 ± 12, vào trong 8 ± 8. Trái: lên đầu −1 ± 15, ra trước 14 ± 11, vào trong 8 ± 5. Hướng giống Deshmukh 2022 (phải lên đầu 16,8 mm, trái ra trước 7,5 mm), mức lớn hơn.
- Góc ngang sai trung vị 8°, góc đầu–chân 10°. Độ sâu thật lớn hơn dự tính trung bình 11 mm.
- 9 thận khác không có đường vào đạt giới hạn, 13 thận có điểm da nằm ngoài phim.
- Sai số ghép hình trung vị: thận 2,0 mm, cột sống 1,6 mm. Đỉnh mào chậu, không dùng khi ghép, lệch −9 đến +8 mm (p5–p95), nên không có ca nào ghép nhầm sang đốt sống khác.

**Kết luận: không được dùng thẳng góc tính từ phim ngửa để chọc.** Mức dịch trung bình cũng không cứu được vì khác biệt giữa người với người quá lớn. Nên chụp CT nằm sấp để lập kế hoạch, và luôn xác định lại bằng C-arm hoặc siêu âm.

Giới hạn của phép so này: ruột bơm khí, nín thở khi tỉnh, không gối kê bụng, đài đích là cực dưới chứ không phải đài có sỏi.

## 5. Tư thế ghi trong phim

2/249 phim (2/125 người) ghi sai tư thế: một phim sấp ghi là ngửa, một phim ngửa ghi là sấp. Phần mềm nhận ra cả hai nhờ vị trí cột sống. Nếu tin theo phim thì điểm vào sẽ bị lật.

## 6. Giao diện

Chạy tự động trên Chromium, màn hình máy tính và khổ điện thoại 390 px: ca mẫu, phim thật có sỏi cấy, phim nằm sấp nén zip, file rác, trình duyệt chặn Web Worker, trình duyệt chặn WebAssembly. Bản một file không gửi yêu cầu mạng nào. Lưu rồi mở lại kế hoạch cho kết quả giống hệt. Chưa thử trên điện thoại thật, Safari hay Firefox.

## Chưa kiểm tra

- Sỏi san hô, ống thông JJ, dẫn lưu thận, thận ghép, thận móng ngựa, thận ứ nước nặng.
- So thể tích với phần mềm khác, với người đo, hoặc với sỏi cân đo thật.
- Góc và điểm vào so với đường chọc thật.

## Chạy lại

```
npm test
npx vite-node scripts/validate-mixed.ts
npx vite-node scripts/validate-volume.ts 700 <thư mục DICOM>
npx vite-node scripts/validate-organs.ts <thư mục TotalSegmentator> <danh sách ca> <ra.json>
npx vite-node scripts/scan-ctc.ts <mã> <thư mục ra> <phim ngửa> [phim sấp]
npx vite-node scripts/restone.ts 0/1 <thư mục ra> <ra.json>
npx vite-node scripts/implant-ctc.ts 0/1 <thư mục ra> <ra.json>
npx vite-node scripts/pairs.ts 0/1 <thư mục ra> <ghép hình.json> <ra.json>
```

`pairs.ts` cần file ghép hình do `scripts/regpairs.py` tạo.
