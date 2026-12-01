# TWIST FACTORY — Studio Sản Xuất Hoạt Hình Dọc 9:16 Offline

**TWIST FACTORY** là studio sản xuất phim hoạt hình ngắn dọc `9:16` hoàn toàn **offline-first** cho TikTok và video ngắn.

- **Không cần AI API hay LLM khi chạy** (không Gemini API, không OpenAI/Claude API, không Ollama).
- **Quy trình nhập đa định dạng**: Nhận kịch bản JSON, Markdown Screenplay, văn bản thường (`.txt`), phụ đề (`.srt`, `.vtt`) và gói sản xuất `.zip` từ bất kỳ công cụ viết bên ngoài nào.
- **Bộ mẫu biên kịch ngoài (External Writer Toolkit)**: Tích hợp sẵn 8 mẫu prompt đồng bộ trực tiếp từ schema để sao chép sang công cụ viết bên ngoài.
- **Động cơ hình ảnh 2.5D Hybrid**: Kết hợp ảnh nền riêng từng cảnh, nhân vật tách nền (PNG/SVG), lớp trung cảnh/tiền cảnh parallax, Character Bible, Environment Library và bộ rig hoạt hình 2D SVG dự phòng.
- **Âm thanh & Phụ đề cục bộ**: Ưu tiên giọng đọc offline (Piper Neural / eSpeak NG), hỗ trợ giọng thu âm thật WAV/MP3/M4A/OGG, nhạc nền nhập riêng, tự động hạ nhạc (auto-ducking), xuất cả `.srt` và `.vtt`, xem trước vùng an toàn TikTok.
- **Gói xuất bản đầy đủ**: `final.mp4` (`1080×1920`, H.264 `yuv420p`, AAC 48 kHz `+faststart`), `preview.mp4` (`540×960`), `cover.png`, `contact-sheet.png`, `subtitles.srt`, `subtitles.vtt`, `script.md`, `tiktok-caption.txt`, `hashtags.txt`, `production-manifest.json`, `asset-licenses.json`, `render-info.json` và báo cáo `quality-report.json` 4 phần trung thực.

## Cài đặt & Chạy trên Windows 10 / 11

1. Cài **Node.js 22 LTS** và đảm bảo máy có **Google Chrome** hoặc **Microsoft Edge**.
2. Giải nén thư mục dự án, chạy **`Setup-Studio.cmd`** để cài thư viện (`npm ci`) và đóng gói giao diện Studio (`npm run build`).
3. *(Tùy chọn)* Chạy **`Setup-Voice.cmd`** để tải giọng đọc tiếng Việt cục bộ **Piper Neural** (~60 MB). Nếu bỏ qua, Studio dùng ngay **eSpeak NG** tích hợp sẵn offline.
4. Chạy **`Start-Studio.cmd`** để mở Studio tại `http://127.0.0.1:4177`.
5. Chạy **`Stop-Studio.cmd`** khi muốn dừng máy chủ an toàn.

## Lệnh phát triển (Developer)

```bash
npm install
npm test
npm run lint
npm run build
npm run dev
```

## Minh bạch & Tuân thủ

- Studio không có tài khoản người dùng, không tự động đăng tải lên TikTok, không dùng bot tương tác và không dự đoán lượt xem / doanh thu.
- Người dùng tự xác minh bản quyền tài nguyên nhập vào (theo dõi trong `asset-licenses.json`) và tự bật nhãn công bố nội dung AI/tổng hợp trên TikTok nếu áp dụng.
