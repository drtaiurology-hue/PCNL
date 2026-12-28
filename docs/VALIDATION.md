# Kiểm định kỹ thuật

Đây là kiểm định kỹ thuật, **chưa phải thẩm định lâm sàng**. Không có bệnh nhân sỏi thận thật nào trong các phép thử dưới đây.

## Dữ liệu

- Mô hình số ổ bụng do phần mềm tự dựng (`src/core/phantom.ts`).
- Một cặp CT nằm ngửa và nằm sấp của cùng một người, bộ công khai CT COLONOGRAPHY (TCIA, tải qua NCI Imaging Data Commons), 0,605 × 0,605 × 1 mm. Người này không có sỏi thận, nên sỏi được cấy số vào ảnh thật.

## Thể tích sỏi

Sỏi cầu cấy vào nhu mô gan của CT thật, nhiễu trung vị 44 HU, 12 vị trí cho mỗi cỡ. Cả 216 viên đều được tìm thấy, không viên nào bị tách đôi. Sai số thể tích, trung bình ± độ lệch chuẩn:

| Đường kính | 400 HU | 700 HU | 1100 HU |
|---|---|---|---|
| 3 mm | +32 ± 14 % | +7 ± 7 % | −1 ± 5 % |
| 4 mm | +4 ± 9 % | −9 ± 4 % | −13 ± 2 % |
| 5 mm | +2 ± 5 % | −6 ± 3 % | −8 ± 2 % |
| 6 mm | +2 ± 4 % | −5 ± 2 % | −7 ± 1 % |
| 8 mm | +4 ± 2 % | −1 ± 1 % | −2 ± 1 % |
| 12 mm | +4 ± 1 % | +1 ± 0 % | −1 ± 0 % |

12 vị trí được chọn trong các hộp vốn không báo sỏi giả, nên bảng này không đo tỷ lệ dương tính giả.

Ba viên cấy vào thận trái, khoanh sát thận: 1.378 so với 1.407 mm³ (−2 %), 165 so với 181 mm³ (−8,5 %), 52 so với 66 mm³ (−21 %, viên 5 mm, 500 HU).

## Dương tính giả

- 174 hộp nhu mô không có sỏi: 137 hộp cho kết quả rỗng. Trong 37 hộp còn lại, 7 hộp có đốm dưới 300 HU không chạm biên, nghi do nhiễu. 30 hộp kia chưa được xem từng hộp để biết nguyên nhân.
- Khoanh rộng quanh thận trái đã cấy 3 viên: phần mềm đếm **7 viên**, tổng 1.660 mm³ so với 1.653 mm³ thật. 4 cấu trúc dư (6–41 mm³) không phải sỏi. Vì vậy phải duyệt từng dòng trong bảng.
- Trước khi có quy tắc loại cấu trúc sát khí ruột, cùng vùng khoanh đó báo 38 viên, do thuốc cản quang trong đại tràng. Quy tắc này được đặt ra trên chính ca đó, chưa thử trên ca khác. Nó có thể loại nhầm sỏi thật nằm cách khí không quá 5 mm.

## Đường kim

- Mô hình số: độ sâu sai dưới 1 mm, đường giữa sai dưới 2 mm. Đường chọc qua xương sườn 12 và qua phổi bị loại đúng.
- CT thật: phần mềm đề xuất được đường vào. Chưa có phẫu thuật viên nào đánh giá các đường này.

## Từ nằm ngửa sang nằm sấp

Một trường hợp duy nhất (N = 1, thận trái), khớp ảnh tự động riêng cho cột sống (tương quan 0,93) và cho thận (0,81), kiểm tra bằng mắt:

| | Dự tính từ CT nằm ngửa | Trên CT nằm sấp |
|---|---|---|
| Góc ngang | 28° | 16° |
| Góc đầu–chân | 0° | 11° |
| Độ sâu | 103 mm | 121 mm |

- Cực dưới thận dịch 17 mm ra trước, 4 mm lên đầu và 6 mm vào trong so với cột sống. Mặc định cho thận trái trong phần mềm là 7,5 mm ra trước.
- Cả hai góc đổi gần như hoàn toàn do tư thế thân: chỉ tính chuyển động của cột sống đã ra 16° và 11°. Phần mềm không biết thay đổi tư thế này.
- Độ sâu tăng 18 mm là do thận dịch ra trước.
- Điểm vào da được giả định dịch cùng cột sống. Độ dịch của da chưa được đo.

## Chưa kiểm tra

- CT của bệnh nhân sỏi thận thật, sỏi san hô, ống thông JJ, thì bài tiết.
- So với phần mềm đo thể tích khác hoặc với người đo.
- Góc và điểm vào so với đường chọc thật dưới C-arm hoặc siêu âm.

## Chạy lại

```
npm test
npx vite-node scripts/validate-volume.ts 700 <thư mục DICOM>
npx vite-node scripts/validate.ts <thư mục DICOM đã cấy sỏi> <truth.json>
```

Hai script CT thật dùng tọa độ của riêng cặp phim nói trên.
