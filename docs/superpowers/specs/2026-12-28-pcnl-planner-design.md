# Lập kế hoạch đường vào PCNL từ CT – thiết kế

Ngày 2026-12-28. Đã được người dùng duyệt ("Đồng ý các hướng ban đầu").

## Mục đích
Giúp phẫu thuật viên lập kế hoạch trước mổ cho tán sỏi thận qua da (PCNL) nằm sấp:
đếm sỏi, đo thể tích, xem hình 3D, xác định điểm vào da, góc và độ sâu kim.
Không thay C-arm hay siêu âm trong mổ.

## Ràng buộc do người dùng xác nhận
- CT chụp **nằm ngửa**, mổ **nằm sấp**. Mọi góc và vị trí tính từ phim nằm ngửa là **ước tính**.
- Chưa rõ có thì bài xuất hay không: phần mềm phải dùng được với cả phim không cản quang.

## Mục tiêu
1. **Nạp phim**: thư mục DICOM hoặc .zip, xử lý trong trình duyệt, không gửi dữ liệu đi. Tự đọc tư thế chụp;
   cảnh báo lát cắt > 1 mm, thiếu lát, phim có cản quang.
2. **Sỏi**: khoanh vùng thận; tách từng viên theo ngưỡng 50 % đậm độ của chính viên đó (Demehri 2011).
   Bảng: số viên, thể tích mm³, đường kính lớn nhất, HU trung bình, tổng thể tích. Loại được cấu trúc nhận nhầm.
3. **3D**: sỏi, xương, da, đường kim; kèm ba mặt phẳng ngang, đứng dọc, đứng ngang.
4. **Đường đâm**: người dùng đánh dấu đài đích; phần mềm đề xuất đường từ phía sau bên, tránh xương và phổi.
   Báo: khoảng cách điểm vào da đến đường giữa cột sống, xương sườn 12, mào chậu; góc trên mặt phẳng ngang,
   góc đầu–chân; độ sâu da–đài.
5. **An toàn**: lát cắt dọc đường kim để tự kiểm tra đại tràng, gan, lách, màng phổi.
6. **Báo cáo PDF**.
7. **Kiểm định**: mô hình số biết trước thể tích và góc; CT công khai.

## Không làm
Tự chọn đài đích; tự phân đoạn đại tràng/gan/lách/màng phổi; dẫn đường trong mổ; lưu trữ hồ sơ; máy chủ.

## Điều làm hỏng sản phẩm
Nhầm bên phải/trái; nhầm đầu/chân; trình bày ước tính từ phim ngửa như số đo thật; im lặng khi không kiểm tra được.

## Các cách đã cân nhắc
| Cách | Đánh đổi |
|---|---|
| **Ứng dụng chạy hoàn toàn trong trình duyệt (đã chọn)** | Dữ liệu bệnh nhân không rời máy, dùng được khi không có mạng; tính toán giới hạn bởi máy người dùng |
| Máy chủ Python + mô hình học sâu | Phân đoạn thận/đại tràng tự động; phải gửi CT lên máy chủ, cần GPU, vận hành và pháp lý phức tạp |
| Plugin 3D Slicer | Sẵn công cụ; không phải ứng dụng web, phải cài đặt |

## Quyết định của người viết (người dùng có thể đổi)
- TypeScript + Vite, three.js, dicom-parser; đóng gói **một file HTML** mở được trực tiếp, không cần mạng.
- Hiệu chỉnh ngửa → sấp: không giả vờ biết chính xác. Kết quả chính là phép quay cứng 180°; kèm **kịch bản dịch chuyển thận**
  theo Deshmukh 2022 (chỉ dùng dịch chuyển có ý nghĩa thống kê: thận phải lên đầu 16,8 mm; thận trái ra trước 7,5 mm),
  chỉnh được, để thấy góc và độ sâu thay đổi bao nhiêu với cùng điểm vào da.
- Điểm thứ hai tùy chọn (bể thận/cổ đài) cho trục đài; đường kim lệch trục ít được ưu tiên, vì chọc qua đáy đài
  an toàn mạch máu hơn qua cổ đài (Sampaio 1992).
- Quy ước góc: tư thế sấp, bàn nằm ngang. Góc ngang = góc của hình chiếu kim lên mặt phẳng ngang so với phương thẳng đứng.
  Góc đầu–chân = góc giữa kim và mặt phẳng ngang của cơ thể. Hai góc này cũng là góc xoay và góc nghiêng C-arm khi ngắm dọc kim (bull's-eye).
- Từ chối phim không phải axial, nghiêng khung > 2°, hoặc thiếu lát; cảnh báo khi nghiêng nhẹ.
- Báo cáo mặc định có họ tên, mã bệnh nhân (tránh nhầm người); có nút ẩn danh.

## Tài liệu
- Demehri S. Radiology 2011;258:915. doi:10.1148/radiol.10100333
- Deshmukh A. J Endourol 2022;36:124. doi:10.1089/end.2021.0217
- Hur KJ. Urolithiasis 2021;49:585. doi:10.1007/s00240-021-01272-4
- Salem SM. Urol Ann 2023;15:197. doi:10.4103/ua.ua_82_22
- Sampaio FJ. J Urol 1992;148:1769. doi:10.1016/s0022-5347(17)37024-6
