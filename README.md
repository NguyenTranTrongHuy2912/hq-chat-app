# HQ Chat App

Ứng dụng chat realtime: nhắn tin, gửi ảnh/video/file/thoại, gọi voice/video, trợ lý AI, quản trị hệ thống.

## Kiến trúc

```
App (Expo / React Native)
   │  REST + WebSocket              ── gọi voice/video ──▶ LiveKit
   │                                ── upload media ─────▶ Cloudinary (gateway ký chữ ký)
   ▼
API Gateway (FastAPI, JWT)  ──▶  Gemini (trợ lý AI), Expo Push (thông báo đẩy)
   │  gRPC
   ▼
Backend (Java gRPC)  ──▶  MongoDB
                     ──▶  Email OTP (SMTP hoặc Brevo)
```

Âm thanh và hình ảnh của cuộc gọi không đi qua gateway. App xin token từ gateway rồi vào phòng LiveKit trực tiếp.

## Các thành phần

| Thư mục | Công nghệ | Vai trò | Repo gốc |
|---|---|---|---|
| `mobile-app/` | Expo, React Native, TypeScript, Redux Toolkit, RTK Query, Tamagui, LiveKit | Giao diện, gọi API, WebSocket, cuộc gọi | [mobile-app](https://github.com/NguyenTranTrongHuy2912/mobile-app) |
| `api-gateway/` | Python, FastAPI, JWT (HS256), slowapi | REST API, WebSocket, ký và kiểm tra token, giới hạn tốc độ, token LiveKit, ký upload Cloudinary, trợ lý AI | [api-gateway](https://github.com/NguyenTranTrongHuy2912/api-gateway) |
| `java-grpc-backend/` | Java 21, gRPC, Protocol Buffers, MongoDB, BCrypt | Nghiệp vụ tài khoản, OTP, tin nhắn, phòng chat, bạn bè, sự kiện realtime | [java-grpc-backend](https://github.com/NguyenTranTrongHuy2912/java-grpc-backend) |

Repo này gộp cả 3 thành phần để tiện nộp bài. Các repo gốc vẫn giữ nguyên lịch sử commit. Cách cài đặt chi tiết, danh sách API và cấu hình của từng phần nằm trong `README.md` của thư mục tương ứng.

## Dịch vụ bên ngoài

| Dịch vụ | Dùng cho | Cấu hình ở |
|---|---|---|
| MongoDB (Atlas hoặc máy cục bộ) | Lưu toàn bộ dữ liệu | backend và gateway |
| Cloudinary | Lưu ảnh, video, tài liệu | gateway |
| LiveKit | Âm thanh và hình ảnh của cuộc gọi | gateway (app chỉ nhận token) |
| Google Gemini | Trợ lý AI, tóm tắt, dịch, tìm kiếm ngữ nghĩa | gateway |
| Brevo hoặc SMTP | Gửi email OTP | backend |
| Expo Push | Thông báo đẩy | gateway |

Chỉ MongoDB và `JWT_SECRET` là bắt buộc để chạy được phần chat cơ bản. Thiếu các dịch vụ còn lại thì tính năng tương ứng (upload, gọi điện, AI, gửi email thật) sẽ không hoạt động.

## Yêu cầu

- Docker và Docker Compose (cách chạy nhanh nhất cho backend và gateway)
- Một MongoDB: tài khoản Atlas hoặc MongoDB chạy trên máy. Docker Compose của repo này **không** có MongoDB
- Hoặc chạy thủ công: Node.js bản LTS, JDK 21 và Maven, Python 3.12
- Ứng dụng di động dùng module native (LiveKit, WebRTC) nên **không chạy được trong Expo Go**. Cần bản development build: Android Studio, hoặc dựng bằng EAS

## Cấu hình biến môi trường

Mỗi dịch vụ có file mẫu `.env.example`. Sao chép thành `.env` rồi điền giá trị thật:

```bash
cp api-gateway/.env.example api-gateway/.env
cp java-grpc-backend/.env.example java-grpc-backend/.env
```

Backend (`java-grpc-backend/.env`):

- `MONGO_URI`, `MONGO_DB_NAME`: kết nối MongoDB (bắt buộc)
- `OTP_SECRET`: khóa để băm mã OTP, tạo bằng `openssl rand -hex 32` (bắt buộc)
- `MAIL_MODE`: `console` (in OTP ra log, dùng khi phát triển), `smtp` hoặc `brevo`. Kèm theo là `SMTP_*` hoặc `BREVO_API_KEY` và `MAIL_FROM_EMAIL`. Dùng `brevo` khi nơi triển khai chặn cổng SMTP
- `ADMIN_EMAILS`: email được cấp quyền ADMIN

Gateway (`api-gateway/.env`):

- `JWT_SECRET` (bắt buộc), `JWT_EXPIRE_DAYS` (mặc định 3)
- `JAVA_GRPC_TARGET`: địa chỉ backend (Docker Compose tự đặt thành `backend:50051`)
- `MONGO_URI`, `MONGO_DB_NAME`: dùng cùng database với backend. Thiếu thì danh sách admin, tin đã gắn sao, poll và các chi tiết của lịch sử tin nhắn sẽ trống
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`: gửi ảnh, video, tài liệu
- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`: gọi voice/video. Khóa bí mật chỉ đặt ở gateway, không đưa vào app
- `GEMINI_API_KEY`: trợ lý AI. Thiếu thì AI trả lời bằng phương án dự phòng có sẵn
- `ADMIN_EMAILS`, `ALLOWED_ORIGINS` (tùy chọn)

Ứng dụng di động (tùy chọn): đặt `EXPO_PUBLIC_API_URL` trong `mobile-app/.env`. Mặc định app dùng gateway đã triển khai trên Render.

## Chạy bằng Docker

`docker-compose.yml` chạy hai dịch vụ: `backend` (không mở cổng ra ngoài, chỉ gateway trong cùng mạng Docker gọi tới) và `gateway` (mở cổng 8000). Mỗi dịch vụ đọc file `.env` của mình.

```bash
docker compose up --build
```

Gateway chạy ở `http://localhost:8000`, tài liệu API ở `http://localhost:8000/docs`. Ứng dụng di động gọi vào `http://<IP máy>:8000`, nên điện thoại và máy tính phải cùng mạng Wi-Fi.

Ứng dụng di động không nằm trong Compose, hãy chạy riêng theo phần dưới.

## Chạy thủ công (theo thứ tự)

### 1. Backend

```bash
cd java-grpc-backend
mvn clean compile
mvn exec:java -Dexec.mainClass="iuh.fit.grpc.GrpcServerApp"
```

Backend lắng nghe ở cổng 50051.

### 2. Gateway

```bash
cd api-gateway
python -m venv .venv
.venv\Scripts\activate          # Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

### 3. Mobile app

```bash
cd mobile-app
npm install
# nếu chạy gateway trên máy, đặt EXPO_PUBLIC_API_URL=http://<IP máy>:8000 trong .env
npm run android      # dựng và cài development build (chỉ cần làm lại khi đổi thư viện native)
npm start            # mở app trên development build
```

Có thể dựng bản development trên đám mây thay cho `npm run android`: `npx eas-cli build --profile development --platform android`.

## Triển khai

- Gateway có `Dockerfile` riêng (`uvicorn` chạy ở cổng `PORT`). Bản gateway hiện chạy trên Render.
- `api-gateway/start.sh` dành cho cách chạy cả backend Java và gateway trong một container, khi nền tảng chỉ cho một dịch vụ. Cách này cần image có cả Java và code backend.
- Khi triển khai, đặt biến môi trường trực tiếp trên nền tảng, không đưa file `.env` vào image.
- Bản cài trên điện thoại build bằng EAS (`preview` cho APK nội bộ, `production` cho bản phát hành).

## Tính năng chính

- Đăng ký bằng OTP email, đăng nhập, quên mật khẩu
- Chat riêng và nhóm: sửa, thu hồi, ghim, react, chuyển tiếp, dịch, đánh dấu sao, bình chọn, trả lời tin nhắn
- Gửi ảnh, video, tài liệu, tin nhắn thoại
- Gọi voice/video một-một và gọi nhóm (LiveKit)
- Trợ lý AI: hỏi đáp, viết lại, tóm tắt, dịch, tìm kiếm ngữ nghĩa, hỏi đáp trên nội dung phòng
- Bạn bè: tìm kiếm, gợi ý, lời mời, trạng thái đang online
- Ghi chú tâm trạng (thought note) hiện trên danh sách phòng
- Thông báo đẩy và thông báo trong app
- Trang quản trị: thống kê hệ thống, danh sách người dùng và phòng (chỉ siêu dữ liệu, không đọc nội dung tin nhắn), tạo người dùng bằng OTP, nâng quyền ADMIN, khóa tài khoản, ép đăng xuất

## Bảo mật

- Mật khẩu băm BCrypt (cost 12) ở backend Java. Mã OTP chỉ lưu dạng băm HMAC-SHA256, dùng một lần, hết hạn sau 5 phút
- JWT ký HS256 ở gateway, hết hạn sau 3 ngày (đổi bằng `JWT_EXPIRE_DAYS`), bị thu hồi khi đổi mật khẩu, khóa tài khoản hoặc ép đăng xuất
- Giới hạn tốc độ cho các endpoint đăng nhập, đăng ký, OTP, upload và cuộc gọi
- Khóa API của LiveKit, Cloudinary và Gemini chỉ nằm ở gateway. App chỉ nhận token ngắn hạn hoặc chữ ký upload
- Gateway che thông tin cá nhân (số điện thoại, email, khóa bí mật) trong nội dung chat trước khi đưa vào lệnh gửi cho AI
- Không đưa file `.env` thật vào repo

## Tài khoản quản trị

Muốn có tài khoản ADMIN, đặt email của bạn vào `ADMIN_EMAILS` (ở backend và gateway), khởi động lại hai dịch vụ rồi đăng ký bằng email đó trong app. Sau khi đăng nhập, tài khoản này vào được trang quản trị và có thể tạo thêm người dùng khác. Nếu chạy với `MAIL_MODE=console`, mã OTP được in ra log của backend.

## Liên hệ

- Nguyễn Trần Trọng Huy
- Email: 23671451.huy@student.iuh.edu.vn
- GitHub: [NguyenTranTrongHuy2912](https://github.com/NguyenTranTrongHuy2912)