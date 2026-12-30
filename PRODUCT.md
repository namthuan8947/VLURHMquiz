# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Sinh viên Khoa Răng Hàm Mặt Trường Đại học Văn Lang (VLU) sử dụng để tự ôn thi cuối kỳ/giữa kỳ và làm đề luyện tập cùng nhóm hoặc cùng lớp trên máy tính và điện thoại.

## Product Purpose

Cung cấp môi trường làm bài trắc nghiệm trực tuyến nhẹ, tốc độ cao phục vụ ôn thi các học phần Răng Hàm Mặt theo chuẩn đầu ra (CLO). Thành công được đo bằng việc sinh viên luyện đề nhanh bằng bàn phím, kiểm tra ngay đáp án đúng/sai kèm cơ sở loại trừ, tra cứu trực tiếp đúng tài liệu học phần trên Google Drive và theo dõi được tiến độ cải thiện qua lịch sử, thống kê và bảng xếp hạng.

## Positioning

Khác với công cụ làm quiz tổng quát chỉ chấm điểm đúng/sai, mỗi câu hỏi trong ứng dụng gắn trực tiếp với cấu trúc chuẩn đầu ra CLO của học phần, tách bạch rõ phần giải thích đáp án đúng với phần loại trừ từng phương án nhiễu, và trỏ link trực tiếp tới đúng file bài giảng/tài liệu gốc trên Google Drive `Elearning VLU`.

## Operating Context

- Triển khai dạng web tĩnh trên GitHub Pages (`https://github.com/namthuan8947/VLURHMquiz`).
- Sinh viên làm bài trên máy tính (ưu tiên thao tác nhanh bằng bàn phím: `1–4` / `A–D`, `Space`, `Enter`, `←`/`→`, bôi đen highlight trực tiếp trên đề) và trên điện thoại (xem và phóng to ảnh X-quang, ảnh lâm sàng).
- Nguồn học liệu gốc nằm trên thư mục Google Drive `Elearning VLU` của học phần (`261_71DEOP40033_01 — Bệnh học miệng – hàm mặt 3`).

## Capabilities and Constraints

- **Tính năng đã xác nhận:**
  - Đăng nhập cơ bản theo Họ tên và MSSV/Lớp (không bắt buộc) ở góc phải thanh điều hướng.
  - Hai chế độ làm bài: **Kiểm tra** (chấm khi nộp) và **Tập luyện** (hiện đáp án, lời giải tách đúng/sai và link tài liệu Drive ngay khi chọn).
  - Xáo trộn câu hỏi/đáp án, đánh dấu câu xem lại, bảng chuyển câu, bôi đen highlight/xóa highlight trực tiếp trên đề bài, phóng to ảnh lâm sàng/X-quang bằng lightbox.
  - Lưu lịch sử làm bài cục bộ (`localStorage`), xuất CSV, thống kê chi tiết theo đề/thí sinh/CLO/chủ đề/câu hay sai, và bảng xếp hạng riêng cho từng đề.
- **Ràng buộc kỹ thuật bền vững:**
  - Giữ kiến trúc web tĩnh thuần HTML/CSS/JS, không bước build phức tạp, chạy trực tiếp trên GitHub Pages.
  - Không thêm chữ mô tả thừa, ghi chú lan man hay nhãn kỹ thuật lên giao diện người dùng; giữ hiển thị số phiên bản nhỏ gọn ở góc màn hình.
- **Điểm mở chưa quyết định:**
  - Đồng bộ bảng xếp hạng và lịch sử đa thiết bị (backend/online) chưa được triển khai; hiện lưu hoàn toàn cục bộ trên trình duyệt.

## Brand Commitments

- Mang bản sắc nhận diện Đại học Văn Lang (VLU) — Khoa Răng Hàm Mặt.
- Giao diện tối giản, trực diện, không dùng ngôn ngữ quảng cáo hay mô tả thừa.
- Không hiển thị logo lớn ở thanh điều hướng; các tab điều hướng nằm bên trái, khu vực tài khoản ở góc phải.

## Evidence on Hand

- `quizzes.js`: 2 bộ đề thực tế học phần Bệnh học miệng – hàm mặt 3 (`BHM3 - Đề giữa kì 25 câu` và `BHM3 - Đề ôn thi 80 câu theo CLO`) kèm lời giải chi tiết và 26 liên kết tới file tài liệu gốc trên Google Drive `Elearning VLU`.
- `assets/bhm3/`: 9 ảnh lâm sàng và phim X-quang độ phân giải gốc cho các câu 1, 13, 19, 49, 55, 56, 57, 61, 78 (đề 80 câu) / 7, 8, 9, 14, 16, 17, 19, 24, 25 (đề 25 câu).

## Product Principles

- **Tốc độ thao tác làm bài là ưu tiên số một:** Mọi thao tác từ chọn đề, chọn đáp án bằng phím tắt, highlight dữ kiện lâm sàng đến chuyển câu đều phải tức thì, không độ trễ.
- **Học hiểu bản chất thay vì học vẹt:** Mọi câu hỏi đều tách rõ lý do đúng, lý do loại trừ phương án sai và gắn thẳng tài liệu nguồn để kiểm chứng.
- **Tối giản không gian đọc đề:** Loại bỏ mọi chữ thừa, nhãn gây nhiễu hoặc lộ gợi ý khi đang làm bài; ưu tiên khả năng đọc đoạn bệnh án dài và quan sát rõ ảnh X-quang/lâm sàng.
- **Nhẹ, tự chủ và bền vững trên GitHub Pages:** Không phụ thuộc server hay toolchain nặng, dễ bổ sung bộ đề mới và triển khai ngay bằng một lệnh git push.
