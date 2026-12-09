# HQ Chat App

Ứng dụng chat realtime: nhắn tin, gửi ảnh/video/file/thoại, gọi voice/video, trợ lý AI, quản trị hệ thống.

## Kiến trúc

```
App (Expo / React Native)
   │  REST + WebSocket
   ▼
API Gateway (FastAPI, JWT)
   │  gRPC
   ▼
Backend (Java gRPC)  ──▶  MongoDB
```

## Các thành phần

| Thư mục | Công nghệ | Vai trò | Repo gốc |
|---|---|---|---|
| `mobile-app/` | Expo, React Native, TypeScript, Redux Toolkit, RTK Query, Tamagui | Giao diện, gọi API, WebSocket, WebRTC | [mobile-app](https://github.com/NguyenTranTrongHuy2912/mobile-app) |
| `api-gateway/` | Python, FastAPI, JWT (HS256) | REST API, WebSocket, ký và kiểm tra token | [api-gateway](https://github.com/NguyenTranTrongHuy2912/api-gateway) |
| `java-grpc-backend/` | Java 21, gRPC, Protocol Buffers, MongoDB, BCrypt | Nghiệp vụ tài khoản, tin nhắn, phòng chat | [java-grpc-backend](https://github.com/NguyenTranTrongHuy2912/java-grpc-backend) |

Repo này gộp cả 3 thành phần để tiện nộp bài. Các repo gốc vẫn giữ nguyên lịch sử commit.

## Yêu cầu

- Docker và Docker Compose (cách chạy nhanh nhất)
- Hoặc chạy thủ công: Node.js 18+, Java 21, Python 3.10+, MongoDB

## Cấu hình biến môi trường

Mỗi dịch vụ có file mẫu `.env.example`. Sao chép thành `.env` rồi điền giá trị thật:

```bash
cp api-gateway/.env.example api-gateway/.env
cp java-grpc-backend/.env.example java-grpc-backend/.env
```

- Gateway: `JWT_SECRET` (bắt buộc), `JWT_EXPIRE_DAYS` (mặc định 3), `JAVA_GRPC_TARGET`, `MONGO_URI`, `REDIS_URL` (tùy chọn)
- Backend: `ADMIN_EMAILS` (email được cấp quyền ADMIN), cấu hình MongoDB và gửi email OTP

## Chạy bằng Docker

```bash
docker-compose up --build
```

## Chạy thủ công (theo thứ tự)

### 1. Backend
```bash
cd java-grpc-backend
# TODO: lệnh build/chạy (Maven hoặc Gradle)
```

### 2. Gateway
```bash
cd api-gateway
python -m venv .venv
.venv\Scripts\activate          # Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
# TODO: lệnh chạy, ví dụ: uvicorn main:app --port 8000
```

### 3. Mobile app
```bash
cd mobile-app
npm install
# sửa địa chỉ server trong src/config.ts
npx expo start
```

## Tính năng chính

- Đăng ký bằng OTP email, đăng nhập, quên mật khẩu
- Chat riêng và nhóm: sửa, thu hồi, ghim, react, chuyển tiếp, dịch, đánh dấu sao, bình chọn
- Gửi ảnh, video, tài liệu, tin nhắn thoại
- Gọi voice/video (WebRTC), gọi nhóm
- Trợ lý AI: hỏi đáp, viết lại, tóm tắt, tìm kiếm ngữ nghĩa
- Bạn bè: tìm kiếm, gợi ý, lời mời
- Trang quản trị: thống kê, phân quyền, khóa/xóa tài khoản

## Bảo mật

- Mật khẩu băm BCrypt (cost 12) ở backend Java
- JWT ký HS256 ở gateway, hết hạn sau 3 ngày, bị thu hồi khi đổi mật khẩu hoặc khóa tài khoản
- Không đưa file `.env` thật vào repo

## Tài khoản demo

- Admin: TODO
- User: TODO

## Liên hệ

- Nguyễn Trần Trọng Huy
- Email: 23671451.huy@student.iuh.edu.vn
- GitHub: [NguyenTranTrongHuy2912](https://github.com/NguyenTranTrongHuy2912)
