# Air-ơi — Nền tảng 3D Giám sát, Phân tích & AI Chất lượng Không khí Việt Nam

[![Deploy Air-oi to GitHub Pages](https://github.com/nguyencaominh1729/air-oi/actions/workflows/deploy.yml/badge.svg)](https://github.com/nguyencaominh1729/air-oi/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-7EE0A3.svg)](./LICENSE)

**Live Demo:** [https://nguyencaominh1729.github.io/air-oi/](https://nguyencaominh1729.github.io/air-oi/)

**Air-ơi** là ứng dụng web tương tác 3D kết hợp Khoa học Dữ liệu, Học máy chạy trực tiếp trên trình duyệt và Thị giác Máy tính (Computer Vision) nhằm trực quan hóa chất lượng không khí tại **Hà Nội**, **Hải Phòng** và **TP. Hồ Chí Minh** giai đoạn **2022–2026**, đồng bộ dữ liệu thời gian thực từ **Open-Meteo**.

---

## Tính năng nổi bật

### 1. Data Lab 3D (`#lab`)
- **Giám sát LIVE thời gian thực:** Đồng bộ chỉ số US AQI, PM2.5, PM10, NO₂, O₃, SO₂, CO từ Open-Meteo Air Quality API (tự động chuyển sang chế độ fallback an toàn khi offline).
- **Khám phá dữ liệu 3.882 ngày (05/08/2022 – 18/02/2026):** Biểu đồ chuỗi thời gian (Time-Series Explorer), bản đồ nhiệt theo mùa (Seasonality Heatmap), biểu đồ phân tán PM2.5–AQI, phân tích thống kê phân vị & phát hiện đỉnh bất thường (`|Z| > 3`).
- **Đối chiếu chuẩn WHO 2021:** Đánh giá tỷ lệ ngày vượt ngưỡng khuyến nghị của WHO trên 6 chỉ tiêu khí quyển (`PM2.5`, `PM10`, `CO`, `NO₂`, `SO₂`, `O₃`).
- **Phòng Lab Học máy (Client-side Random Forest):** Chạy trực tiếp mô hình **Random Forest 150 cây quyết định** (`rf_model.json`, lazy-load) trên trình duyệt để mô phỏng và dự báo US AQI ngày tiếp theo.
- **Trực quan hóa 3D:** Khối không gian khí quyển tương tác (`AtmosphericDiorama3D`, `PollutionCube3D`).

### 2. Stage Showcase (`#stage`)
- **3D Storytelling & Time-Lapse 2022–2026:** Kể chuyện không gian 3D bằng Three.js mô phỏng diễn biến chất lượng không khí theo từng mốc sự kiện và tua nhanh theo thời gian.
- **Webcam AR & DCP Sky Analyzer:**
  - Bộ lọc AR mô phỏng mật độ bụi mịn theo dữ liệu thật của từng thành phố, tích hợp MediaPipe Face/Hand Landmarker nhận diện vùng mũi–miệng và cảnh báo khẩu trang N95 khi `PM2.5 > 35 µg/m³`.
  - Phân tích ảnh bầu trời bằng thuật toán **Dark Channel Prior (DCP)** để tính chỉ số mù khí quyển (Haze Score), ước lượng độ dày quang học sol khí (AOD) và xuất bản đồ nhiệt (có sẵn 3 ảnh mẫu và hỗ trợ tải ảnh cục bộ).
- **Air Ninja (Chém bụi mịn):** Mini-game Computer Vision 35 giây điều khiển bằng cử chỉ 2 tay qua webcam (hoặc chuột/chạm) để chém hạt PM2.5, né bẫy NO₂ và vượt qua Boss đỉnh ô nhiễm Hải Phòng.

---

## Tóm tắt dữ liệu & Mô hình

### Bộ dữ liệu (`3.882` bản ghi sạch / `1.294` ngày mỗi thành phố)

| Thành phố | US AQI TB | PM2.5 TB (µg/m³) | NO₂ TB (µg/m³) | Đỉnh US AQI (Ngày) | Ngày vượt AQI 150 |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Hà Nội** | 118,06 | 44,80 | 27,14 | 190,25 (15/04/2025) | 311 (24,03%) |
| **Hải Phòng** | 92,36 | 32,33 | 14,64 | 280,54 (19/05/2023) | 115 (8,89%) |
| **TP.HCM** | 81,56 | 26,33 | 31,88 | 158,17 (01/12/2025) | 9 (0,70%) |

> Lưu ý: Giai đoạn dữ liệu từ `05/08/2022` đến `18/02/2026` (năm 2022 và 2026 chưa đủ 12 tháng).

### Đánh giá mô hình dự báo US AQI ngày tiếp theo
Phân chia theo thời gian tại mốc `2025-06-04` (`3.099` mẫu huấn luyện · `777` mẫu kiểm thử · 15 đặc trưng):

| Mô hình | MAE | RMSE | R² |
| --- | ---: | ---: | ---: |
| **Random Forest (150 cây)** | **10,35** | **13,39** | **0,8434** |
| Linear Regression | 12,56 | 16,03 | 0,7755 |
| Baseline (Hôm nay = Ngày mai) | 17,81 | 23,87 | 0,5018 |

---

## Phím tắt nhanh

| Phím tắt | Chức năng |
| --- | --- |
| `1` | Chuyển sang **Data Lab 3D** (`#lab`) |
| `2` | Chuyển sang **Stage Showcase** (`#stage`) |
| `G` | Mở nhanh mini-game **Air Ninja** |
| `Ctrl + K` / `Cmd + K` | Mở **Command Palette** (nhảy nhanh tới từng phân tích/sân khấu) |

---

## Công nghệ sử dụng

- **Frontend:** React 19, TypeScript 5.9, Vite 6, Tailwind CSS 4, Lucide Icons
- **Đồ họa 3D:** Three.js (`three`)
- **Thị giác máy tính:** MediaPipe Tasks Vision (`@mediapipe/tasks-vision`) — xử lý 100% cục bộ trên trình duyệt, không gửi dữ liệu camera ra máy chủ ngoài
- **Kiểm thử & Triển khai:** Vitest 4, GitHub Actions → GitHub Pages

---

## Cài đặt & Chạy cục bộ

Yêu cầu: **Node.js >= 20** và **npm**.

```bash
git clone https://github.com/nguyencaominh1729/air-oi.git
cd air-oi/web
npm ci
npm run dev
```

### Các lệnh hữu ích (trong thư mục `web/`)

```bash
npm run dev      # Khởi chạy dev server (Vite)
npm test         # Chạy toàn bộ unit tests (Vitest)
npm run build    # Kiểm tra TypeScript (tsc --noEmit) & build production
npm run preview  # Xem trước bản build production cục bộ
```

> **Lưu ý về Camera:** Các tính năng Webcam AR và Air Ninja dùng webcam cần trình duyệt cấp quyền truy cập camera (hỗ trợ tốt trên `localhost` và HTTPS GitHub Pages). Nếu không dùng webcam, bạn vẫn có thể phân tích ảnh bầu trời bằng DCP và chơi Air Ninja bằng chuột hoặc cảm ứng.

---

## Cấu trúc thư mục

```text
.
├── .github/workflows/deploy.yml     # CI/CD: test, build & deploy lên GitHub Pages
├── web/
│   ├── public/
│   │   ├── favicon.svg              # Biểu tượng ứng dụng
│   │   ├── data/
│   │   │   ├── air_quality_bundle.json  # Bộ dữ liệu & thống kê 2022–2026
│   │   │   └── rf_model.json            # Mô hình Random Forest 150 cây (lazy-load)
│   │   └── images/sky/              # 3 ảnh bầu trời mẫu cho bộ phân tích DCP
│   └── src/
│       ├── components/
│       │   ├── lab/                 # Các module biểu đồ, LIVE card & ML Lab
│       │   ├── stage/               # 3D Storytelling, Webcam AR/DCP & Air Ninja
│       │   └── three/               # Các thành phần đồ họa Three.js
│       ├── hooks/                   # Live AQI & MediaPipe vision pipeline hooks
│       ├── lib/                     # Logic tính toán, ML inference, DCP, CV & unit tests
│       └── types/                   # Định nghĩa kiểu dữ liệu TypeScript
├── LICENSE
└── README.md
```

---

## Nguồn dữ liệu & Ghi công

- **Open-Meteo Air Quality API:** Dữ liệu không khí thời gian thực được cung cấp bởi [Open-Meteo](https://open-meteo.com/) theo giấy phép [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **WHO Global Air Quality Guidelines (2021):** Ngưỡng tham chiếu chất lượng không khí cho 6 chỉ tiêu khí quyển.
- **Google MediaPipe:** Mô hình Face Landmarker & Hand Landmarker cho nhận diện cử chỉ trên trình duyệt.

---

## Giấy phép

Phát hành theo giấy phép [MIT](./LICENSE).
