<div align="center">
  <img src="assets/images/splash/asinu_brand_logo.png" alt="Logo Asinu" width="320" />
  <h1>Asinu</h1>
  <p><strong>Sức khỏe của bạn, mỗi ngày.</strong></p>
  <p>Ứng dụng theo dõi sức khỏe cá nhân, check-in và kết nối gia đình trên iOS và Android.</p>
  <a href="https://github.com/DIABOT-dev/asinu/actions/workflows/ci.yml">
    <img src="https://github.com/DIABOT-dev/asinu/actions/workflows/ci.yml/badge.svg" alt="Trạng thái Mobile CI" />
  </a>
</div>

## Tổng quan

Asinu giúp người dùng ghi nhận tình trạng sức khỏe, theo dõi chỉ số, kết nối người thân và trao đổi với chuyên gia. Ứng dụng ưu tiên thao tác đơn giản, chữ dễ đọc và hướng dẫn rõ ràng, đặc biệt với người lớn tuổi.

Repository này chứa ứng dụng **React Native / Expo**. Xác thực, dữ liệu sức khỏe, quyền sử dụng, xác minh giao dịch và các tác vụ nền do **Asinu Backend** quản lý. **Dr.Asinu** vận hành ca tư vấn và **CRM** xử lý dữ liệu nghiệp vụ theo phạm vi tích hợp.

## Mục lục

- [Tính năng](#tính-năng)
- [Gói Miễn phí và An Tâm](#gói-miễn-phí-và-an-tâm)
- [Kiến trúc hệ thống](#kiến-trúc-hệ-thống)
- [Cấu trúc repository](#cấu-trúc-repository)
- [Chạy local với Metro](#chạy-local-với-metro)
- [Cấu hình môi trường](#cấu-hình-môi-trường)
- [Build và phát hành](#build-và-phát-hành)
- [Kiểm tra chất lượng](#kiểm-tra-chất-lượng)
- [Giao diện, âm thanh và quyền riêng tư](#giao-diện-âm-thanh-và-quyền-riêng-tư)
- [Tài liệu và đóng góp](#tài-liệu-và-đóng-góp)

## Tính năng

Thanh điều hướng chính có ba tab **Trang chủ**, **Kết nối** và **Tiện ích**. Hồ sơ, Tổng quan sức khỏe và Thông báo mở qua các lối vào riêng trong app.

| Nhóm                                | Người dùng có thể làm gì                                                                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Check-in sức khỏe**               | Ghi nhận tình trạng và dấu hiệu bất thường, trả lời câu hỏi theo tình huống, đọc hoặc nghe kết quả, xem lịch sử check-in.                                  |
| **Chỉ số và lịch sức khỏe**         | Ghi huyết áp, đường huyết, thuốc và các dữ liệu được bật theo cấu hình. Xem lịch, nhật ký và tổng quan theo thời gian.                                     |
| **Nhắc thuốc và thông báo**         | Quản lý lịch dùng thuốc, lời nhắc và quyền thông báo. Mở nội dung liên quan từ thông báo trên thiết bị.                                                    |
| **Kết nối người thân**              | Mời, chấp nhận và quản lý kết nối qua mã QR. Cấp quyền xem dữ liệu hoặc nhận cảnh báo theo từng người.                                                     |
| **Tín hiệu sớm và trợ lý Asinu AI** | Xem diễn biến cần quan tâm, đặt câu hỏi và sử dụng các thao tác được hỗ trợ theo quyền AI và cấu hình của app.                                             |
| **Tổng đài check-in**               | Người dùng có quyền phù hợp có thể đặt giờ, cá nhân hóa lời nhắc, nhận cuộc gọi check-in và chuyển tiếp tới người thân khi cần kiểm tra.                   |
| **Tư vấn chuyên gia**               | Gửi yêu cầu, đính kèm thông tin, theo dõi trạng thái và trao đổi qua chat hoặc cuộc gọi khi khả dụng. Nếu ca trả phí đã có ca bù, mở ca mới ngay từ ca cũ. |
| **Tài khoản và gói sử dụng**        | Quản lý hồ sơ, cỡ chữ, ngôn ngữ, quyền dữ liệu, thanh toán và khôi phục giao dịch.                                                                         |

Nội dung check-in, Tín hiệu sớm và Asinu AI hỗ trợ ghi nhận, sàng lọc và định hướng. Đánh giá lâm sàng và quyết định chăm sóc thuộc chuyên gia y tế.

### Minh họa check-in

<table>
  <tr>
    <td align="center" width="33%">
      <img src="assets/images/checkin-guide/slide1_daily_checkin.png" alt="Người dùng check-in sức khỏe mỗi ngày" width="240" /><br />
      <strong>Check-in mỗi ngày</strong>
    </td>
    <td align="center" width="33%">
      <img src="assets/images/checkin-guide/slide3_abnormal_signs.png" alt="Người dùng ghi nhận dấu hiệu bất thường" width="240" /><br />
      <strong>Ghi nhận dấu hiệu</strong>
    </td>
    <td align="center" width="33%">
      <img src="assets/images/checkin-guide/slide5_listen_results.png" alt="Người dùng nghe kết quả check-in" width="240" /><br />
      <strong>Nghe kết quả</strong>
    </td>
  </tr>
</table>

## Gói Miễn phí và An Tâm

| Gói      | Số người được bảo vệ | Giá tháng dự phòng | Giá năm dự phòng | Lượt tư vấn trong gói năm |
| -------- | -------------------: | -----------------: | ---------------: | ------------------------: |
| Miễn phí |                    1 |                0 ₫ |              0 ₫ |                         — |
| An Tâm 2 |                    2 |          149.000 ₫ |      1.199.000 ₫ |                         2 |
| An Tâm 4 |                    4 |          199.000 ₫ |      1.499.000 ₫ |                         4 |
| An Tâm 8 |                    8 |          249.000 ₫ |      1.799.000 ₫ |                         8 |

Giá An Tâm trên bảng lấy từ [danh mục hiển thị dự phòng](src/features/iap/iap.catalog.ts). Khi mua, app đối chiếu sản phẩm với backend và hiển thị giá do App Store hoặc Google Play trả về. Backend xác minh giao dịch, quyền gói, số người được bảo vệ và lượt tư vấn.

Gói Miễn phí hỗ trợ theo dõi sức khỏe và check-in. An Tâm bổ sung tổng đài và các luồng đánh giá, nhắc nhở hoặc chuyển tiếp phù hợp với quyền gói. Chủ gói quản lý thành viên được bảo vệ. Quyền kết nối, quyền xem hồ sơ và quyền nhận thông báo được cấp riêng.

## Kiến trúc hệ thống

```mermaid
flowchart LR
    MOBILE["Asinu App<br/>iOS và Android"] -->|"HTTPS API"| ASINU["Asinu Backend"]
    MOBILE -->|"Thanh toán gói"| STORE["App Store và Google Play"]
    ASINU --> ADB[("PostgreSQL Asinu")]
    ASINU <-->|"Yêu cầu tư vấn và trạng thái ca"| DOCTOR["Dr.Asinu"]
    ASINU -->|"Sự kiện nghiệp vụ"| CRM["Asinu CRM"]
    DOCTOR -.-> EMR["EMR ngoại trú · Phạm vi bàn giao"]
```

| Thành phần                                                   | Trách nhiệm                                                                                                                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Asinu App**                                                | Điều hướng, trải nghiệm người dùng, bộ nhớ trên thiết bị và tích hợp native. App gọi API qua [API client dùng chung](src/lib/apiClient.ts). |
| [Asinu Backend](https://github.com/DIABOT-dev/backend.asinu) | Xác thực, hồ sơ, check-in, chỉ số, quyền chia sẻ, AI, tổng đài, giao dịch và đồng bộ tư vấn.                                                |
| [Dr.Asinu](https://github.com/Duong-Anh-Duc/asinu-doctor)    | Xử lý hàng đợi, phân công bác sĩ, hội thoại, cập nhật trạng thái ca và hoạt động chuyên gia.                                                |
| [Asinu CRM](https://github.com/Duong-Anh-Duc/asinu-crm)      | Quản lý khách hàng và quy trình vận hành bằng dữ liệu được chia sẻ qua sự kiện tích hợp.                                                    |

App truy cập dữ liệu qua Asinu Backend. Doctor API và CRM trao đổi dữ liệu theo hợp đồng tích hợp của từng hệ thống. Database và migration được quản lý từ repository sở hữu dịch vụ.

Luồng EMR ngoại trú thuộc phạm vi bàn giao. Khi tích hợp, app hỗ trợ ghi nhận tại nhà, xác nhận chia sẻ và nhận đơn thuốc hoặc mã đơn từ phòng khám theo quyền được cấp. [Yêu cầu tích hợp EMR](https://github.com/Duong-Anh-Duc/asinu-doctor/blob/main/docs/DOCTOR_EMR_REQUIREMENTS.md)

### API theo nhóm chức năng

| Nhóm                      | Đường dẫn tiêu biểu                                                       |
| ------------------------- | ------------------------------------------------------------------------- |
| Hồ sơ và cấu hình         | `/api/mobile/profile`, `/api/mobile/flags`, `/api/mobile/appearance`      |
| Check-in và chỉ số        | `/api/mobile/checkin/*`, `/api/mobile/checkin-call/*`, `/api/mobile/logs` |
| Tổng quan và Tín hiệu sớm | `/api/mobile/tree`, `/api/early-signals/*`                                |
| Tư vấn chuyên gia         | `/api/doctor/tasks`, `/api/doctor/tasks/:taskId/messages`                 |
| Quyền gói và giao dịch    | `/api/subscriptions/status`, `/api/iap/products`, `/api/iap/verify`       |

Method, payload, quyền truy cập và cách xử lý lỗi nằm trong mã nguồn của từng [feature](src/features/).

## Cấu trúc repository

```text
asinu/
├── app/                    # Route và layout của Expo Router
│   ├── (tabs)/             # Trang chủ, Kết nối và Tiện ích
│   ├── logs/               # Màn nhập và xem chỉ số
│   ├── checkin-call/       # Cấu hình và màn hình cuộc gọi
│   └── doctor-consultation/ # Chi tiết ca tư vấn
├── src/
│   ├── features/           # API, store và logic theo tính năng
│   ├── components/         # Thành phần UI, modal và trạng thái tải
│   ├── providers/          # Session và Query cấp ứng dụng
│   ├── lib/                # HTTP, lưu trữ, âm thanh và realtime
│   ├── i18n/locales/       # Chuỗi tiếng Việt và tiếng Anh
│   └── styles/            # Theme, typography, màu và khoảng cách
├── assets/                 # Logo, minh họa, icon và âm thanh
├── ios/ và android/        # Native project
├── native/ và plugins/     # Mã và cấu hình native dùng trong build
├── patches/                # Bản vá áp dụng khi cài dependency
└── scripts/ và docs/       # Regression, hướng dẫn và tài liệu tích hợp
```

Mã hiện tại dùng **Expo SDK 57**, **React Native 0.86.3**, **React 19.2.3** và **TypeScript 6**. Expo Router quản lý route. Zustand và TanStack Query xử lý state và dữ liệu. i18next quản lý bản dịch. Native project bật New Architecture, dùng bundle ID/package `com.asinu.lite` và scheme `asinu-lite`. [Dependency](package.json) · [Cấu hình Expo](app.json)

## Chạy local với Metro

### Chuẩn bị

- Dùng **Node.js 22.22.3** để khớp Mobile CI và EAS production. Repository khai báo **npm 10.9.0**.
- Cài Asinu development build trên điện thoại hoặc simulator. Nếu build trên máy, cần Xcode trên macOS cho iOS và Android SDK/JDK cho Android.
- Dùng backend kiểm thử hoặc chạy [Asinu Backend](https://github.com/DIABOT-dev/backend.asinu) theo README của dịch vụ.

Với checkout mới, cài dependency từ lockfile và tạo file cấu hình local.

```bash
git clone https://github.com/DIABOT-dev/asinu.git
cd asinu
npm ci
cp .env.example .env.local
```

### Chọn địa chỉ API

Với backend local đang nghe cổng `3300`, có thể dùng cấu hình sau và thay URL theo thiết bị. Nếu backend nghe cổng khác, dùng cổng thực tế.

```dotenv
EXPO_PUBLIC_APP_ENV=dev
EXPO_PUBLIC_API_BASE_URL=http://localhost:3300
EXPO_PUBLIC_USE_MOCK_OAUTH=false
EXPO_PUBLIC_PAYMENT_METHOD=iap
```

| Môi trường chạy app                    | URL backend local                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------ |
| iOS Simulator trên máy chạy backend    | `http://localhost:3300`                                                                    |
| Android Emulator trên máy chạy backend | `http://10.0.2.2:3300`                                                                     |
| Điện thoại thật                        | IP LAN của máy backend hoặc URL HTTPS của môi trường kiểm thử mà điện thoại truy cập được. |

### Khởi động và kiểm tra

```bash
npm start
```

Metro mặc định chạy ở cổng **8081** với `--dev-client --scheme asinu-lite --clear`. Mở Asinu development build đã cài để kết nối. Điện thoại thật cần truy cập được địa chỉ Metro, thường qua cùng mạng LAN. Địa chỉ Metro tải JavaScript và địa chỉ API phục vụ dữ liệu là hai cấu hình riêng.

Trong terminal khác, kiểm tra Metro và backend. Ví dụ này dùng backend local ở cổng `3300`.

```bash
curl -fsS http://127.0.0.1:8081/status
curl -fsS http://127.0.0.1:3300/api/readyz
```

Metro trả `packager-status:running`; kiểm tra thêm log bundle khi thiết bị mở app để xác nhận thiết bị đã tải JavaScript. Nếu chưa cài development build hoặc vừa đổi module, quyền hoặc tài nguyên native, build lại cho nền tảng tương ứng.

```bash
npm run ios
# Hoặc trên Android
npm run android
```

Các luồng IAP, WebRTC và cuộc gọi dựa vào module native của Asinu. Kiểm thử các luồng này bằng development build hoặc preview build phù hợp trên nền tảng mục tiêu.

## Cấu hình môi trường

Dùng [.env.example](.env.example) làm mẫu và lưu giá trị riêng cho máy trong `.env.local`. [eas.json](eas.json) định nghĩa cấu hình theo profile build.

| Biến                                     | Phạm vi                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_APP_ENV`                    | Chọn `dev`, `staging` hoặc `prod`.                                                                                            |
| `EXPO_PUBLIC_API_BASE_URL`               | URL gốc của backend, ví dụ `https://asinu.top`. Các client tự thêm tiền tố `/api`.                                            |
| `EXPO_PUBLIC_DOCTOR_TENANT_ID`           | Tenant dùng trong luồng tích hợp tư vấn.                                                                                      |
| `EXPO_PUBLIC_PAYMENT_METHOD`             | Cấu hình điểm vào thanh toán theo bản build. Gói An Tâm dùng IAP.                                                             |
| `EXPO_PUBLIC_USE_MOCK_OAUTH`             | Cấu hình nhánh mock có hỗ trợ khi phát triển. Dùng `false` để kiểm tra đăng nhập thật.                                        |
| Các định danh OAuth trong `.env.example` | Google, Apple và Zalo theo nền tảng và môi trường.                                                                            |
| `EXPO_PUBLIC_CHRISTMAS_PREVIEW`          | Bật xem thử Noel trong JS development build khi backend cũ chưa trả cờ giao diện. Giá trị `false` từ backend vẫn có hiệu lực. |

Biến `EXPO_PUBLIC_*` được đóng gói vào app. Đặt khóa ký, API key riêng, thông tin database và secret xác minh giao dịch ở backend hoặc kho bí mật của môi trường phát hành.

## Build và phát hành

Cần EAS CLI và tài khoản có quyền trên project Asinu. Chọn một profile theo mục đích build.

| Profile                 | Sử dụng                                                                      |
| ----------------------- | ---------------------------------------------------------------------------- |
| `development`           | Development client cho máy thật. Cần Metro để tải JavaScript khi phát triển. |
| `development-vps`       | Development client với API trỏ đến backend trên VPS.                         |
| `development-simulator` | Development client cho iOS Simulator.                                        |
| `simulator-standalone`  | Build iOS Simulator có bundle đi kèm, chạy độc lập với Metro.                |
| `preview`               | Phân phối nội bộ, hỗ trợ kiểm thử iOS và Android APK.                        |
| `production`            | Build để gửi Store, tự tăng build number. Android xuất AAB.                  |

```bash
eas build --profile development-simulator --platform ios
eas build --profile preview --platform android
eas build --profile production --platform all
```

Preview và production hiện trỏ `https://asinu.top`. Khi thử giao dịch sandbox, đối chiếu URL backend, SKU và chế độ xác minh receipt. [Hướng dẫn build có IAP](docs/DEPLOY_IAP.md)

### CI/CD và deploy VPS

| Pipeline                                                                                  | Điều kiện chạy                           | Kết quả                                                                                                       |
| ----------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| [Mobile CI](.github/workflows/ci.yml)                                                     | Push hoặc pull request vào `main`.       | Kiểm tra kiểu dữ liệu, API contract, regression, bản dịch, assets, lint và export bundle iOS/Android.         |
| [Mobile CD](.github/workflows/cd.yml)                                                     | Chạy thủ công hoặc push tag `mobile-v*`. | Tạo EAS build. Tag kích hoạt production build cho cả iOS và Android. Submit lên Store là một bước riêng.      |
| [Asinu Backend CI/CD](https://github.com/DIABOT-dev/backend.asinu/actions)                | Workflow của backend.                    | Kiểm thử, đóng gói dịch vụ, chạy migration PostgreSQL và triển khai backend lên VPS theo cấu hình môi trường. |
| [Doctor CI/CD](https://github.com/Duong-Anh-Duc/asinu-doctor/actions/workflows/ci-cd.yml) | Workflow của Doctor.                     | Kiểm thử, build, chạy migration của Doctor và triển khai Doctor Web/API lên VPS.                              |

Việc cập nhật API trên VPS và phát hành bản mobile có vòng đời riêng. Sau deploy, kiểm tra API readiness và phiên bản backend. Sau build mobile, cài đúng artifact để kiểm tra luồng native trước khi submit.

## Kiểm tra chất lượng

Các kiểm tra cơ bản chạy từ thư mục app.

```bash
npm run type-check
npm run lint
npm run i18n:check
npm run lint:assets
```

| Lệnh                                                           | Phạm vi                                                                    |
| -------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `npm run test:startup-modals`                                  | Khởi động, màn tải, modal và thứ tự hiển thị.                              |
| `npm run test:home-checkin`                                    | Trang chủ, check-in và giao diện Noel theo route.                          |
| `npm run test:doctor-consultation`                             | Lịch sử và hội thoại tư vấn, trạng thái ca bù.                             |
| `npm run test:checkin-state`                                   | Luồng cuộc gọi, cấu hình, cá nhân hóa và điểm vào từ Trang chủ.            |
| `npm run test:checkin-native`, `npm run test:checkin-audio`    | Khả năng native, handoff và vòng đời phát âm thanh.                        |
| `npm run test:profile-edit`, `npm run test:care-circle-health` | Lưu hồ sơ, quyền xem dữ liệu gia đình và cài đặt.                          |
| `npm run test:interactions`, `npm run test:security`           | Điều hướng, tương tác và các hồi quy liên quan phiên đăng nhập và dữ liệu. |

Đối chiếu API với bản checkout của Asinu Backend. `ASINU_BACKEND_DIR` nhận đường dẫn tới repository backend.

```bash
ASINU_BACKEND_DIR=../backend.asinu npm run test:api-contract
ASINU_BACKEND_DIR=../backend.asinu npm run test:checkin-contract
```

Các script contract kiểm tra method và đường dẫn trong mã nguồn. Với thay đổi về IAP, push, cuộc gọi ở nền, quyền hệ điều hành hoặc cỡ chữ, kiểm tra thêm trên thiết bị thật hoặc sandbox phù hợp.

## Giao diện, âm thanh và quyền riêng tư

### Trạng thái tải và giao diện Noel

Các màn được cấu hình có thể dùng [màn tải thương hiệu](src/components/state/FeatureLoadingScreen.tsx) khi chờ dữ liệu lần đầu trong phiên JavaScript. Màn tải chỉ xuất hiện trên route đang mở; lần mở lại trong cùng phiên dùng trạng thái tải của tính năng. Màn nhẹ như thông báo dùng trạng thái tải phù hợp với nội dung.

Giao diện Noel áp dụng cho màn hình, modal của app và màn tải. Mascot đi bộ xuất hiện ở Trang chủ. Người dùng bật/tắt trong **Cá nhân → Giao diện và ngôn ngữ** khi backend cho phép. Backend điều khiển toàn hệ thống bằng `CHRISTMAS_THEME_ENABLED` và công bố trạng thái qua `/api/mobile/appearance`. [Cấu hình Noel phía app](src/features/christmas/christmas.store.ts)

### Nội dung và tài nguyên

- Chuỗi tiếng Việt và tiếng Anh nằm trong [src/i18n/locales](src/i18n/locales/). Khi thêm nội dung, cập nhật cả `vi` và `en` và dùng `useTranslation`.
- Tái sử dụng [theme và typography](src/styles/) cùng thành phần chữ hỗ trợ cỡ chữ của app. Kiểm tra màn nhỏ, chữ lớn, trạng thái tải, trống và lỗi.
- Chuông native dùng manifest [notification-sounds.json](src/config/notification-sounds.json). Khi đổi tài nguyên native, chạy `npm run sounds:sync`, `npm run test:notification-sounds` rồi build lại app.
- Âm thanh lời nhắc và kết luận có thể lấy từ backend. App xử lý vòng đời phát, tải lại và chuyển giữa màn gọi native với màn trong app. [Nguồn native tổng đài](native/checkin-call/) · [Expo plugin](plugins/withAsinuCheckinCalls.js)

### Quyền dữ liệu

- Quyền xem dữ liệu sức khỏe được cấp riêng với việc kết nối người thân. Backend kiểm tra phạm vi ở API.
- Người dùng quản lý quyền AI, nhắc nhở và quyền của thiết bị theo từng luồng. Microphone, camera và vị trí được sử dụng theo chức năng tương ứng khi được cấp quyền.
- Dùng dữ liệu giả lập hoặc đã che danh tính khi ghi log, mở issue hay chia sẻ ảnh kiểm thử. Giữ token, receipt thật và khóa ký ngoài Git.

## Tài liệu và đóng góp

- [Thanh toán, SKU và build IAP](docs/DEPLOY_IAP.md).
- [Ảnh App Store của bản iOS 2.0.4](store-assets/ios/2.0.4/README.md).
- [Tài liệu backend](https://github.com/DIABOT-dev/backend.asinu).
- [Luồng tư vấn và vận hành Doctor](https://github.com/Duong-Anh-Duc/asinu-doctor).
- [Yêu cầu tích hợp EMR ngoại trú](https://github.com/Duong-Anh-Duc/asinu-doctor/blob/main/docs/DOCTOR_EMR_REQUIREMENTS.md).

Khi [báo lỗi](https://github.com/DIABOT-dev/asinu/issues), ghi các bước tái hiện, hành vi dự kiến và thực tế, nền tảng, loại build và phiên bản liên quan. Với thay đổi code, chạy kiểm tra theo nhóm nghiệp vụ, cập nhật cả `vi` và `en`, và kiểm tra contract nếu thay đổi API.

### Quyền sử dụng mã nguồn

Điều kiện sử dụng, sửa đổi và phân phối mã hoặc tài nguyên do chủ dự án xác nhận. Repository hiện chưa có tệp `LICENSE`.
