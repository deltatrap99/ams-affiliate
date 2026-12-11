# 🏗️ AMS — Agent Management System

> Hệ thống quản lý kênh Affiliate dành cho mạng lưới Agent (đối tác giới thiệu) trong lĩnh vực giáo dục.

## 📸 Screenshots

### Dashboard — Tổng quan
- Revenue banner với breakdown chi tiết
- KPI cards: Qualified Lead, Đơn hàng, Hoa hồng, Việc cần làm
- Tier Progress (Bronze → Silver)
- Lead Pipeline trạng thái

### Chiến dịch
- Search & filter campaigns
- Featured campaign banner
- Campaign list với stats chi tiết
- Right panel: Saved filters, Recent, Deadlines

### Lead & Đơn hàng
- Pipeline flow (Mới → Đang gọi → Hợp lệ → Trùng → Xác minh → Bị loại)
- Data table với pagination
- Summary, High-score leads, Rejection reasons

### Tài nguyên nội dung
- Content kit library
- Resource cards với thumbnails
- Quick tools

### Chi tiết chiến dịch
- Campaign hero với KPIs
- Tracking links & Mã ưu đãi
- Cơ chế thù lao & Ranking
- Timeline tiến độ

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | HTML5, CSS3 (Vanilla), JavaScript |
| Fonts | Inter (Google Fonts) |
| Icons | Font Awesome 6 |
| Design | Custom Design System |

## 📁 Project Structure

```
AMS-Affiliate/
├── agent.html / agent.css / agent.js   # Cổng Đại sứ (PWA, một giao diện cho máy tính và điện thoại)
├── register-agent.html                 # Form đăng ký đại sứ
├── sw.js, manifest.json, icon-*.png    # PWA và icon
├── ge-wordmark.png, ge-logo-full.png   # Logo Galaxy Education
├── *.html còn lại                      # Trang cũ, chỉ chuyển hướng vào agent.html
└── admin/                              # CMS (Express) và API
```

## 🚀 Getting Started

```bash
# Clone the repo
git clone https://github.com/YOUR_USERNAME/ams-affiliate.git

# Open in browser
# Simply open index.html, or use a local server:
npx serve .
```

## 📋 Pages

| Page | File | Description |
|------|------|-------------|
| Dashboard | `index.html` | KPIs, Revenue, Tier, Lead pipeline |
| Chiến dịch | `campaigns.html` | Campaign listing + filters |
| Lead & Đơn hàng | `leads.html` | Lead table + pipeline |
| Tài nguyên | `resources.html` | Content kit library |
| Chi tiết | `campaign-detail.html` | Campaign detail view |

## 📝 License

MIT License


## Chạy thử trên máy (AMS 2.0)

```bash
git pull
cd admin
npm install
npm run demo   # tạo dữ liệu mẫu rồi chạy server tại http://localhost:3000
```

- Cổng Đại sứ (một cổng duy nhất, đăng nhập thật): http://localhost:3000/ — đăng nhập `GE-10021` / `demo12345`. Các trang cũ (index, leads, leaderboard, commission, login) tự chuyển về cổng này.
- Admin: http://localhost:3000/admin/ (tài khoản admin hiện có)
- Chỉ chạy server, không dữ liệu mẫu: `npm start`. Chạy test: `npm test`.
- Muốn đổi dữ liệu mẫu: xoá các file sinh ra trong `admin/data/` (agents, orders, contacts... đã được git bỏ qua) rồi chạy lại `npm run demo`.

### Các mục trong cổng đại sứ
- Bảng hoa hồng: %DSC cố định, hệ số tháng và %DSC tháng hiện tại (lấy từ `commission_tables.json`).
- Hồ sơ: đại sứ tự đổi ảnh đại diện, số điện thoại, email (`PATCH /api/agent/me`).
- Xếp hạng: tab Tuyển sinh (doanh thu, học viên) và tab Tuyển dụng (số đại sứ mới mở mã trong tháng).
- Tài nguyên nội dung: mục Tuyển sinh (mỗi thương hiệu HOCMAI, ICAN, FUNiX một dòng) và mục Tuyển dụng. Admin chọn mục và thương hiệu trong trang Nội dung.
- Chiến dịch: theo 3 thương hiệu và Chương trình chung (School Summit, Galaxy Elite Awards). Admin chọn thương hiệu, bật hoặc tắt hiển thị, đặt link mở ngoài và thứ tự trong trang Chiến dịch.
- Thông báo: đánh dấu đã đọc tất cả, đánh dấu đã đọc hoặc chưa đọc từng thông báo.
- ICAN Learning Platform: tạo tài khoản học ICAN, kho tài khoản, thông tin học tập. Đang ở chế độ giả lập (lưu trong `ican_accounts.json`, trạng thái Chờ đồng bộ), chưa gọi API ICAN. Link sản phẩm đặt trong `settings.json` khoá `ican_links`.
