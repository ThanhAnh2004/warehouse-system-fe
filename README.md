# WMS Pro — Giao Diện Quản Lý Kho Hàng Thông Minh (Frontend Web App)

[![React](https://img.shields.io/badge/React-19.2-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8.1-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![React Router](https://img.shields.io/badge/React%20Router-7.x-CA4245?logo=reactrouter&logoColor=white)](https://reactrouter.com/)
[![Chart.js](https://img.shields.io/badge/Chart.js-4.5-FF6384?logo=chartdotjs&logoColor=white)](https://www.chartjs.org/)
[![Recharts](https://img.shields.io/badge/Recharts-3.9-22B5BF)](https://recharts.org/)
[![NGINX](https://img.shields.io/badge/NGINX-Docker%20SPA-009636?logo=nginx&logoColor=white)](https://nginx.org/)

Ứng dụng web **Single Page Application (SPA)** của hệ thống **WMS Pro** — cung cấp giao diện điều hành kho hàng toàn diện theo thời gian thực với **15 màn hình nghiệp vụ**, phân quyền động theo **38 quyền RBAC**, bảng điều khiển **BI & Pareto ABC**, **Sơ đồ Mặt bằng Kệ kho 2D**, **Hỗ trợ Ra quyết định Tồn kho AI (EOQ / ROP / Safety Stock)** và giao diện **Light / Dark Mode** đồng bộ.

---

## Công Nghệ Sử Dụng

| Thành phần | Thư viện / Phiên bản | Mục đích |
| :--- | :--- | :--- |
| **Core Framework** | React `19.2` + Vite `8.1` | Xây dựng giao diện SPA hiệu năng cao & đóng gói production nhanh |
| **Routing & Bảo vệ** | React Router DOM `7.18` | Định tuyến 15 màn hình kèm `ProtectedRoute` kiểm tra quyền RBAC |
| **HTTP Client** | Axios `1.18` | Interceptor tự động đính kèm Bearer JWT, xử lý `401` & cảnh báo mất kết nối `503` |
| **Trực quan hóa BI** | Chart.js `4.5` (`react-chartjs-2`) & Recharts `3.9` | Biểu đồ Combo Nhập-Xuất, Pareto ABC 80/20, Doughnut Sức khỏe tồn kho, Dự báo AI |
| **Xuất Báo Cáo** | SheetJS (`xlsx` `0.18`) | Xuất báo cáo Excel đa trang (**6 Sheet**) & xuất sổ cái giao dịch **CSV** |
| **Biểu tượng & UI** | Lucide React `1.24` + CSS Variables | Bộ icon sắc nét, Glassmorphism hiện đại, chuyển đổi mượt mà Light / Dark Mode |
| **Triển khai** | Docker Multi-stage (`node:22-alpine` → `nginx:alpine`) | Phục vụ bản build tĩnh kèm cấu hình fallback SPA trên port `5173` |

---

## 15 Màn Hình Nghiệp Vụ & Phân Quyền Tuyến Đường

| Đường dẫn | Màn hình | Quyền yêu cầu | Chức năng nổi bật |
| :--- | :--- | :--- | :--- |
| `/` | **Trang chủ (Dashboard)** | `dashboard:read` | 4 nhóm KPI điều hành, sức chứa 3 phân khu, biểu đồ xu hướng 14/30/90 ngày, dự báo AI 7/14/30 ngày, ưu tiên đặt hàng gấp & nhật ký giao dịch trực tiếp |
| `/inventory` | **Quản lý Tồn kho** | `products:read` \| `stock:read` | Tìm kiếm, lọc 7 ngành hàng & lọc theo **Trạng thái tồn kho** (`Hết hàng`, `Dưới Min`, `An toàn`, `Dư thừa`), khai báo mã hàng mới tự tính giá nhập sỉ `75%` |
| `/products/:sku` | **Chi tiết Sản phẩm & AI EOQ** | `products:read` \| `stock:read` | Biểu đồ dự báo AI XGBoost, thẻ **EOQ / ROP / Safety Stock** tùy chỉnh tham số + công thức, nút đặt bổ sung PO tự điền NCC, **Vị trí lưu trữ trên kệ** & **Lịch sử giao dịch của SKU** |
| `/transactions` | **Lịch sử Giao dịch** | `transactions:read` | Nhóm theo 4 loại (`Nhập`, `Xuất`, `Điều chuyển`, `Kiểm kê`), mã phiếu ngắn (`NK/XK/DC/KK-YYMMDD-XXXXXX`), xem **Tiến Trình**, xuất **CSV** & **In Phiếu Giao Dịch** chuẩn PDF |
| `/adjustments` | **Kiểm kê & Điều chỉnh** | `adjustments:read` | Lập báo cáo hư hỏng/đổ vỡ, thất thoát, dôi dư hoặc điều chỉnh kiểm kê (+/-) kèm lọc theo khoảng thời gian & CRUD cho cấp quản lý |
| `/orders` | **Quản lý Đơn hàng (Cửa 02)** | `orders:read` | Tạo đơn bán hàng kiểm tra tồn khả dụng & định dạng SĐT ngay tại form, xuất kho trực tiếp qua **Cửa 02**, hủy đơn hoàn tồn (giới hạn quyền `orders:create`), lịch sử tiến trình tiếng Việt |
| `/procurement` | **Nhà cung cấp & Thu mua (Cửa 01)** | `procurement:read` | Quản lý NCC & bảng giá sỉ riêng từng NCC, tạo đơn PO chỉ chọn sản phẩm của NCC đó, kích hoạt **Đặt Hàng Tự Động (AI)**, duyệt & tiếp nhận hàng Cửa 01 (`APPROVED` & `ORDERED`) |
| `/warehouse-map` | **Sơ đồ Kệ kho 2D** | `locations:read` \| `locations:allocate` | Mặt bằng trực quan 3 phân khu • 6 kệ • 21 tầng Multi-SKU, chuyển đổi chế độ **Sơ đồ 2D / Bảng**, **Gợi ý vị trí cất hàng (Smart Putaway)**, **Hàng chờ phân kệ**, thêm SP lên kệ & chuyển tầng |
| `/locations` | **Danh mục Kệ kho** | `locations:read` | Quản lý cấu hình phân khu, sức chứa tối đa, tải trọng (kg), trạng thái lấp đầy và tự sinh mã tầng kế tiếp theo chuẩn (`A07`, `B09`, `D04`...) |
| `/reports` | **Báo cáo & Thống kê BI** | `reports:read` | Bộ lọc kỳ phân tích linh hoạt (Toàn kỳ / 6T / 3T / Theo tháng), 6 KPI hiệu suất (Vòng quay, DOH, Net Flow), biểu đồ Combo + **Pareto ABC 80/20**, hàng tồn đọng, xuất **Excel 6 Sheet** & **In / Lưu PDF** |
| `/alerts` | **Cảnh báo Kho hàng** | `alerts:read` | Trung tâm rủi ro tồn kho: thống kê hết hàng / sắp hết, đồng bộ trực tiếp, điều hướng thẳng đến trang chi tiết sản phẩm & nút **Đặt bổ sung** tức thì |
| `/users` | **Quản lý Người dùng** | `users:read` | Tìm kiếm, lọc vai trò, thêm/sửa/xóa tài khoản, cấu hình quyền tùy chỉnh; tự động ẩn thao tác sửa/xóa `Admin` đối với `Quản lý kho` |
| `/role-management` | **Phân quyền & Vai trò** | `roles:read` \| `roles:manage` | Ma trận 38 quyền nhóm theo phân hệ, thêm/sửa/xóa vai trò tùy chỉnh (bảo vệ vai trò `Quản trị viên` hệ thống) |
| `/system-health` | **Giám sát Hệ thống** | `system:read` | Theo dõi Heartbeat & độ trễ thời gian thực (8s/lần) của toàn bộ 10 dịch vụ hạ tầng và thao tác **Replay / Clear DLQ** trên RabbitMQ |
| `/profile` | **Hồ sơ Cá nhân** | Đã đăng nhập | Xem lý lịch, cập nhật thông tin & tải ảnh đại diện mới, đổi mật khẩu tài khoản |
| `/login` | **Đăng nhập** | Công khai | Xác thực JWT giải mã UTF-8 chuẩn tiếng Việt, tự điều hướng vào trang đích phù hợp với quyền người dùng |

---

## Cấu Trúc Thư Mục

```text
frontend/
├── public/
├── src/
│   ├── api/
│   │   └── client.js                     # Cấu hình Axios instance & JWT/Error Interceptors
│   ├── components/
│   │   ├── CreatePurchaseOrderModal.jsx  # Modal tạo PO dùng chung (Dashboard, Reports, Alerts, ProductDetails, Procurement)
│   │   ├── EoqCard.jsx                   # Thẻ AI Hỗ trợ Ra quyết định (EOQ, ROP, Safety Stock, Formula Modal)
│   │   ├── Layout.jsx                    # Sidebar phân quyền, Header, Chuyển Dark/Light Mode, Chuông thông báo
│   │   └── ProtectedRoute.jsx            # Bảo vệ tuyến đường theo permission RBAC
│   ├── context/
│   │   ├── AuthContext.jsx               # Quản lý phiên đăng nhập, UTF-8 JWT decoder, helper hasPermission()
│   │   └── DialogContext.jsx             # Hộp thoại Alert / Confirm thống nhất toàn ứng dụng
│   ├── pages/                            # 16 trang giao diện (Login + 15 màn hình nghiệp vụ) & CSS chuyên biệt
│   ├── utils/
│   │   └── minStockCalculator.js         # Công cụ gợi ý ngưỡng tồn tối thiểu (Min Stock) theo ngành hàng & giá
│   ├── App.jsx                           # Định nghĩa toàn bộ tuyến đường & RBAC guards
│   ├── index.css                         # Design tokens (Light/Dark CSS variables) & style toàn cục
│   └── main.jsx                          # Điểm khởi chạy React 19
├── Dockerfile                            # Multi-stage build Node 22 → NGINX Alpine
├── nginx.conf                            # Cấu hình NGINX phục vụ SPA (try_files fallback)
├── vite.config.js                        # Cấu hình Vite bundler
└── package.json
```

---

## Biến Môi Trường

Tạo file `.env` trong thư mục `frontend/` nếu muốn trỏ tới địa chỉ API Gateway tùy chỉnh (mặc định là `http://localhost:8000`):

```env
VITE_API_URL=http://localhost:8000
```

---

## Hướng Dẫn Cài Đặt & Chạy Dự Án

### Yêu cầu
- **Node.js 20+** (khuyên dùng **Node.js 22**)
- **Backend `warehouse-system`** đang chạy tại `http://localhost:8000`

### Chạy môi trường phát triển (Local Dev)

```bash
# 1. Vào thư mục frontend
cd frontend

# 2. Cài đặt dependencies
npm install

# 3. Khởi chạy Vite Dev Server (HMR)
npm run dev
```

Truy cập ứng dụng tại: **`http://localhost:5173`**

### Đóng gói Production & Kiểm tra chất lượng

```bash
# Kiểm tra cú pháp / lint bằng Oxlint
npm run lint

# Build bản production vào thư mục dist/
npm run build

# Xem trước bản build production cục bộ
npm run preview
```

### Triển khai bằng Docker

Frontend đã được tích hợp sẵn trong file `docker-compose.yml` của thư mục `warehouse-system`:

```bash
# Chạy toàn bộ hệ thống (Frontend + Backend) từ thư mục warehouse-system
cd ../warehouse-system
docker compose up -d --build frontend
```

Hoặc build container độc lập trong thư mục `frontend/`:

```bash
docker build -t wms-frontend .
docker run -d -p 5173:80 --name warehouse_frontend wms-frontend
```

---

## Tài Khoản Demo (3 Vai Trò)

Đăng nhập tại `http://localhost:5173/login` (mật khẩu chung: `123456`):

- **Quản trị viên (`38/38` quyền):** `admin@gmail.com` / `123456`
- **Quản lý kho (`33/38` quyền):** `manager@gmail.com` / `123456`
- **Nhân viên kho (`13/38` quyền):** `staff@gmail.com` / `123456`
