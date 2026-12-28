# Kế hoạch đường vào PCNL

Trang web đọc CT sỏi thận, đếm sỏi, đo thể tích, dựng 3D, tính điểm vào da và góc đâm kim cho tán sỏi thận qua da nằm sấp. Phim được xử lý trong trình duyệt, không gửi đi đâu.

**Công cụ hỗ trợ lập kế hoạch, chưa được thẩm định lâm sàng.** Kết quả và giới hạn: [docs/VALIDATION.md](docs/VALIDATION.md).

```
npm install
npm run dev      # chạy khi phát triển
npm test
npm run build    # tạo dist/index.html, một file, mở được không cần mạng
```

## Quy ước góc

- Góc ngang: hình chiếu kim trên mặt phẳng ngang so với phương thẳng đứng. "Vào trong" là mũi kim hướng về cột sống.
- Góc đầu–chân: giữa kim và mặt phẳng ngang của cơ thể. "Lên đầu" là mũi kim hướng lên đầu.
- Góc tính với bàn nằm ngang và thân không xoay so với lúc chụp CT.

## Tài liệu

1. Demehri S, et al. Radiology 2011;258(3):915–922. doi:10.1148/radiol.10100333
2. Deshmukh A, et al. J Endourol 2022;36(1):124–131. doi:10.1089/end.2021.0217
3. Sampaio FJ, et al. J Urol 1992;148(6):1769–1773. doi:10.1016/s0022-5347(17)37024-6
