# Kiến trúc TWIST FACTORY (Offline-First)

## Nguyên tắc cốt lõi
1. **Không có runtime AI API / LLM**: Toàn bộ pipeline (`src/`) chạy tất định trên máy cục bộ. Không gọi Gemini, OpenAI, Anthropic hay Ollama.
2. **Dữ liệu có kiểm chứng schema**: Kịch bản và `ProductionManifest` (`schemaVersion: 1`) được kiểm tra bằng Zod (`src/schema.ts`), không bao giờ thực thi mã từ kịch bản nhập.
3. **Hàng đợi tuần tự có checkpoint**: `src/queue.ts` chạy từng tập một, lưu checkpoint JSON + mã băm chữ ký âm thanh (tái sử dụng WAV khi chỉ sửa phụ đề hoặc hình ảnh).
4. **Kiểm tra kỹ thuật thực tế**: `src/render.ts` dùng `ffprobe`/`ffmpeg` đo luồng video/audio thật và lập báo cáo 4 phần (`A_measuredTechnical`, `B_storyAndStructural`, `C_humanReviewRequired`, `D_limitations`).

## Cấu trúc mô-đun (`src/`)
- `schema.ts`: Schema `Story` (tương thích ngược), `ProductionManifest`, 13 góc máy, 11 chuyển động, 7 chuyển cảnh, 6 kiểu phụ đề, 4 chế độ hình ảnh, 4 hồ sơ TikTok.
- `story.ts`: Trình nhập đa định dạng (`json`, `markdown`, `srt`, `vtt`, `txt`), nhận diện lỗi chi tiết theo cảnh/trường và tạo Prompt Sửa lỗi.
- `toolkit.ts`: Bộ 8 mẫu viết cho công cụ biên kịch bên ngoài, sinh động từ enum thực tế trong `schema.ts`.
- `asset-store.ts`: Quản lý tài nguyên cục bộ (`data/assets/`), kiểm tra chữ ký nhị phân, làm sạch SVG chống XSS, chống trùng SHA-256, giải nén ZIP an toàn chống path-traversal/zip-bomb, Character Bible và Environment Library.
- `director.ts`: Phân tích cấu trúc kịch bản, nhịp, đa dạng góc máy, liên tục hướng mặt và cân bằng góc máy tùy chọn.
- `projects.ts`: Lưu trữ dự án `ProductionProject` (`data/projects.json`).
- `voice.ts` & `audio.ts`: Giọng đọc offline-first (Piper -> eSpeak NG; Edge TTS chỉ bật khi chủ động đặt `TWIST_VOICE_PROVIDER=edge`), giải mã WAV/MP3/M4A/OGG qua FFmpeg, trộn đa nhân vật, auto-ducking, xuất SRT & VTT.
- `camera.ts`, `art.tsx`, `remotion.tsx`: Động cơ dựng 2.5D Hybrid hỗ trợ nền riêng từng cảnh, đa lớp parallax, nhân vật tách nền, rig 2D SVG, hiệu ứng khí quyển và phụ đề vùng an toàn TikTok.
- `render.ts`: Dựng MP4 H.264 `yuv420p` + AAC 48 kHz (30/60 FPS, preset Preview/Standard/Archival), tạo `contact-sheet.png`, `cover.png`, gói xuất đầy đủ và báo cáo QC 4 phần.
- `analytics.ts`: Ghi nhận thủ công số liệu TikTok Studio (`24h`/`72h`/`7d`), tính KPI minh bạch và gợi ý cải thiện theo quy tắc tất định.
- `server.ts` & `server-config.ts`: Máy chủ HTTP hỗ trợ song song chế độ Windows loopback (`127.0.0.1:4177`) và chế độ hosted preview (`0.0.0.0:3000`).
- `app.tsx` & `components/*`: Giao diện Studio tối màu 10 phân khu (Tổng quan, Nhập kịch bản & Bộ mẫu, Tạo phim, Storyboard, Thư viện tài nguyên, Phòng thu, Hàng đợi, Phim của tôi, Thống kê TikTok, Cài đặt).
