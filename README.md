# VLU Quiz — Web Làm Bài Tập Trắc Nghiệm Online

Ứng dụng web làm bài trắc nghiệm tĩnh (HTML/CSS/JS thuần), siêu nhẹ, không cần server hay build step, sẵn sàng triển khai miễn phí trên **GitHub Pages**.

## Tính năng chính
- **Tông màu Đại học Văn Lang (VLU):** Đỏ chủ đạo `#D72134`, xanh navy `#1F2251`, nền sáng tối giản dễ đọc.
- **Nhập tên để làm bài:** Yêu cầu nhập Họ và tên (và tùy chọn MSSV/Lớp), tự ghi nhớ cho lần làm sau.
- **Lưu lịch sử làm bài:** Tự động lưu kết quả vào `localStorage` của trình duyệt, hỗ trợ:
  - Xem thống kê (số lượt làm, điểm trung bình, điểm cao nhất).
  - Xem lại chi tiết từng câu đúng/sai và lời giải của các lần làm trước.
  - Tìm kiếm lịch sử và xuất file `.csv`.
- **Trải nghiệm làm bài mượt mà:** Đồng hồ bấm giờ, thanh tiến độ, bảng chuyển câu nhanh, đánh dấu câu cần xem lại, tùy chọn xáo trộn câu hỏi/đáp án, hỗ trợ phím tắt (`A`–`D`, `←`, `→`).
- **Đề mẫu sẵn sàng kiểm thử:** Đề **Toán lớp 1 (10 câu)** có sẵn lời giải chi tiết.

## Cách chạy thử trên máy
Mở trực tiếp file `index.html` bằng trình duyệt bất kỳ (Chrome, Edge, Safari, Firefox).

## Cách đưa lên GitHub Pages
1. Tạo một repository mới trên GitHub (ví dụ: `vlu-quiz`).
2. Đẩy toàn bộ các file trong thư mục `vlu-quiz-web` (`index.html`, `styles.css`, `quizzes.js`, `app.js`, `README.md`) lên nhánh `main`.
3. Vào **Settings → Pages → Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` / `/ (root)` → nhấn **Save**.
4. Sau 1–2 phút, truy cập link `https://<ten-github>.github.io/<ten-repo>/`.

## Cách thêm đề trắc nghiệm mới
Mở file `quizzes.js` và thêm một đối tượng mới vào mảng `window.VLU_QUIZZES`:

```js
{
  id: 'ten-de-moi',
  title: 'Tên đề thi',
  subject: 'Tên môn học',
  description: 'Mô tả ngắn về đề thi',
  questions: [
    {
      id: 'q1',
      question: 'Nội dung câu hỏi?',
      options: ['Đáp án A', 'Đáp án B', 'Đáp án C', 'Đáp án D'],
      answer: 0, // 0 = A, 1 = B, 2 = C, 3 = D
      explanation: 'Giải thích đáp án đúng.'
    }
  ]
}
```
