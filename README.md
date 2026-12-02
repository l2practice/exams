# Đăng ký gác thi – Khoa Ngoại ngữ, ĐH Đồng Nai

```
Google Sheet (admin)                      Firestore                         Web (GitHub Pages)
 • GiaoVien: email, tổ, vai trò   ──►  teachers / roster / dots / config  ──►  GV: xem + đăng ký
 • Dot: các đợt thi, trạng thái                    ▲                           Tổ trưởng: thêm ca, thống kê
 • Xuất MẪU nộp  ◄── kéo đăng ký ◄────  slots / regs / claims  ◄──────────────  (ghi trực tiếp)
 • Mail nhắc, mật khẩu mới (Apps Script)
```

## 1. Vai trò (admin đặt trong tab `GiaoVien`, cột E)

| Cột E | Vai trò | Thấy gì trên web |
|---|---|---|
| (trống) | Tổ viên | Tổng quan · Đăng ký ca thi · Ca của tôi · Lịch sử gác thi |
| `tt1` | Tổ trưởng tổ Chuyên 1 (SPA) | Như tổ viên, thêm nhóm **Quản lý** (Thống kê giảng viên · Thêm ca thi mới · Danh sách ca thi) |
| `tt2` | Tổ trưởng tổ Chuyên 2 (NNA) | như trên, chỉ với tổ 2 |
| `tt3` | Tổ trưởng tổ Cơ bản | như trên, chỉ với tổ 3 |
| `x` | Quản trị toàn khoa (tuỳ chọn) | như tổ trưởng nhưng cả 3 tổ |

Tổ trưởng chỉ thấy giảng viên của tổ mình và chỉ sửa được số giảng viên cần **của tổ mình**. Firestore rules ép đúng như vậy.
Cột C (Tổ) là tổ mà GV thuộc về, dùng để đăng ký ca; tổ trưởng cũng đăng ký gác thi như mọi người.

### Giao diện
Theo bản thiết kế của khoa: **thanh bên xanh đêm** (logo DNU, menu), thanh tiêu đề có thẻ người dùng, thẻ số liệu, vòng tiến độ, bảng danh sách. Menu:
- **Giảng viên:** Tổng quan · Đăng ký ca thi · Ca của tôi · Lịch sử gác thi · Cài đặt.
- **Tổ trưởng** thêm nhóm **Quản lý**: Thống kê giảng viên · Thêm ca thi mới (tab *Nhập tay* / *Quét AI*) · Danh sách ca thi.
Trên điện thoại thanh bên thành **thanh tab cố định ở đáy** (tổ trưởng có thêm một mục "Quản lý" và thanh chọn Thống kê | Thêm ca | Danh sách ở đầu trang); nút Đăng xuất nằm ở menu tên người dùng và trong Cài đặt. Chữ cỡ lớn cho người lớn tuổi.
**Logo và ảnh nền:** logo Đại học Đồng Nai ở `docs/logo.png` (dùng cho thanh bên, trang đăng nhập và biểu tượng tab). Muốn có ảnh toà nhà ở trang đăng nhập, bỏ file `docs/hero.jpg` vào thư mục `docs/`; không có thì nền xanh.

## 2. Đợt thi: 3 trạng thái (tab `Dot`, cột D)

- `SOAN`: tổ trưởng đang soạn lịch (thêm ca). GV **chưa thấy**, chưa đăng ký được.
- `MO`: GV đăng ký được đến hạn chót. Tổ trưởng vẫn thêm/sửa ca được.
- `DONG`: khoá, chỉ xem.

## 3. Cài đặt từng bước

### Bước 1 – Firebase (project `exam-registration-2dbda`, tài khoản edragoncloude@gmail.com)
1. **Firestore Database → Rules**: xoá hết, dán toàn bộ `firestore.rules` → **Publish**. (Luật đã đổi nên bắt buộc dán lại.)
2. **Authentication → Sign-in method → Email/Password** phải đang **Enabled**.
3. *Authentication → Settings → Authorized domains* có `l2practice.github.io`.

### Bước 2 – GitHub Pages
Repo *Settings → Pages → Deploy from a branch → `main` → `/docs` → Save*. Địa chỉ: `https://l2practice.github.io/exams/`. Sau mỗi lần cập nhật code, chờ khoảng 1–2 phút; nếu vẫn thấy bản cũ, mở bằng cửa sổ ẩn danh hoặc thêm `?v=2` sau địa chỉ.

### Bước 3 – Apps Script (mở từ chính Google Sheet: *Extensions → Apps Script*)
1. Chỉ giữ **2 file**: `Code.gs` và `appsscript.json`. Xoá `Dialog.gs`/`Dialog.html` nếu còn.
2. Dán đè `apps-script/Code.gs` vào `Code.gs`; `appsscript.json` giữ như trong repo. Bấm **Save**.
3. *Project Settings → Google Cloud Platform (GCP) Project* phải là project number `627604192037` (project `exam-registration-2dbda`). Tài khoản chạy script phải có quyền Owner/Editor trong IAM của project này.
4. **Deploy → Manage deployments** → bút chì cạnh deployment đang có → *Version: New version* → **Deploy**. Kiểm tra:
   - *Execute as:* **Me** (`duongthanhtu.dnu@gmail.com`)
   - *Who has access:* **Anyone**
   Địa chỉ `/exec` giữ nguyên và đã được điền vào `docs/firebase-config.js` (`resetUrl`). Nếu bạn tạo deployment **mới** thì địa chỉ đổi, hãy dán địa chỉ mới vào `resetUrl`.
   Thư "mật khẩu mới" và thư nhắc lịch đều gửi từ tài khoản **chạy script** (`duongthanhtu.dnu@gmail.com`).

### Bước 4 – Google Sheet
1. Tải lại sheet → **Gác thi → Tạo / cập nhật các tab cố định** (cấp quyền nếu được hỏi). Lệnh này cập nhật tiêu đề cột và danh sách chọn, không xoá dữ liệu.
2. Tab **`CauHinh`**: `FIREBASE_PROJECT_ID` = `exam-registration-2dbda`; `FIREBASE_API_KEY` = `AIzaSyBGSAH8PTumv3Acln43exAukE_0iQk16VM`; `webUrl` = `https://l2practice.github.io/exams/`; kiểm tra `namHoc`, `khoaHopLe`.
3. Tab **`GiaoVien`** (từ dòng 2): A Email · B Họ tên · C Tổ (1/2/3) · D Số ca đã gác trước khi dùng app · E Vai trò (`tt1`/`tt2`/`tt3`/`x`/trống). Email phải đúng từng chữ, vì đó là tên đăng nhập.
4. **Gác thi → 0. Tạo đợt thi mới** (mã vd `HK1-2627`, tên vd `HỌC KỲ 1`). Điền **Hạn chót đăng ký** ở tab `Dot`, cột E.

### Bước 5 – Đồng bộ
**Gác thi → 1. Đồng bộ lên Firebase.** Hộp thoại phải báo số đợt, số giảng viên và "Tài khoản đăng nhập: tạo mới N". Tài khoản mới có **mật khẩu mặc định** (hằng số `DEFAULT_PASSWORD` ở đầu `Code.gs`; muốn đổi mà không sửa code thì thêm Script Property `DEFAULT_PASSWORD`) và web mở sẵn trang Cài đặt để GV đổi. Mật khẩu này không hiện ở tab `CauHinh`, trên web hay trong README. Chạy lại bất cứ lúc nào (thêm GV, đổi vai trò, đổi hạn chót, đổi trạng thái đợt); ca thi và đăng ký không bị đụng tới.

#### Tự động đồng bộ (khuyên bật)
**Gác thi → Bật tự động đồng bộ** (làm một lần, cấp quyền khi được hỏi). Từ đó, **sửa tab `GiaoVien`, `Dot` hoặc `CauHinh`** (thêm/xoá/sửa dòng, đổi vai trò, đổi hạn chót hoặc trạng thái đợt) thì khoảng **1 phút sau** Firebase tự cập nhật; nhiều lần sửa liên tiếp được gộp thành một lần chạy.
- Thêm GV mới: tự tạo tài khoản đăng nhập với mật khẩu mặc định.
- **Xoá GV khỏi sheet: GV mất quyền vào web** (gỡ khỏi `teachers`/`roster`; lịch sử đăng ký giữ nguyên). Nếu sheet không còn GV hợp lệ nào thì script không xoá ai, để lỡ xoá nhầm cả bảng không làm mất quyền mọi người.
- Dòng đang gõ dở (thiếu email/tên/tổ) được bỏ qua, các dòng đủ thông tin vẫn đồng bộ.
- Kết quả từng lần nằm ở tab **`NhatKyDongBo`** (mới nhất ở trên: OK / CẦN XEM / LỖI kèm lý do). Tắt bằng **Gác thi → Tắt tự động đồng bộ**.
- Ca thi do tổ trưởng tạo trên web; đăng ký, đổi và hủy ca đi qua Apps Script để xếp chỗ chéo tổ, áp dụng hạn 48 giờ và gửi email cho tổ trưởng.

### Bước 6 – Chạy thử trọn vòng
1. Mở web bằng cửa sổ ẩn danh, đăng nhập bằng email tổ trưởng (lần đầu dùng mật khẩu do Khoa cấp, web mở sẵn trang Cài đặt để đổi).
2. **Quản lý → Thêm ca thi mới**: chọn đợt `SOAN`, nhập ngày, tick ca/khoá/ngành, số GV cần của tổ → *Xem trước* → *Thêm vào đợt*.
3. Ở Sheet đổi trạng thái đợt thành `MO` → **Đồng bộ lại**.
4. Đăng nhập bằng một tổ viên → thẻ **Đăng ký ca thi** → bấm **+**. Kiểm tra đăng ký chéo tổ, đổi ca cho giảng viên khác, hủy ca trước hạn 48 giờ, đổi mật khẩu và Quên mật khẩu.
5. **Gác thi → 2. Kéo đăng ký về Sheet + Xuất MẪU nộp** → so tab `XuatMau_<mã>` với file mẫu của trường → **3. Lưu file .xlsx**.
6. **Gác thi → Gửi thử mail nhắc cho tôi** → nếu ổn: **Cài lịch gửi mail nhắc (mỗi giờ)**.

## 3b. Quét lịch thi từ ảnh bằng AI (tổ trưởng: Quản lý → Thêm ca)
1. Lấy khoá Gemini tại <https://aistudio.google.com/apikey> (Create API key). **Không dán khoá vào web hay GitHub.**
2. Apps Script → **Project Settings → Script Properties → Add script property**: tên `GEMINI_API_KEY`, giá trị là khoá vừa tạo → Save.
3. Sheet: **Gác thi → Tạo / cập nhật các tab cố định** (thêm 2 dòng `geminiModel` và `FIREBASE_API_KEY` vào `CauHinh`). Nếu Google đã ngừng model mặc định thì đổi `geminiModel` sang model Flash mới nhất.
4. **Deploy lại Web App bản mới** (Deploy → Manage deployments → bút chì → New version) vì script có thêm chức năng.
5. Dùng: **Quản lý → Thêm ca**: chọn đợt, nhập số GV cần của tổ → **Chụp bằng camera** (điện thoại mở camera sau) hoặc **Chọn ảnh** → chờ 10–30 giây → bảng xem trước: ô đỏ là chỗ AI chưa chắc, sửa hoặc bỏ tick → **Thêm N ca đã chọn**. AI không tự lưu gì.
- Chỉ tổ trưởng/quản trị gọi được (script kiểm tra phiên đăng nhập và vai trò), tối đa 40 lần quét/người/ngày. Ảnh được thu nhỏ trên máy trước khi gửi.
- Giờ thi AI đọc được đổi thành số ca theo bảng giờ trong `CauHinh` (lệch tối đa 45 phút).

## 3c0. Ca của tôi: bảng · danh sách · lịch tuần
Trang **Ca của tôi** (và Lịch sử gác thi) có ba kiểu xem, nhớ lựa chọn của từng người:
- **Bảng**: ngày, ca, khoá-ngành, môn, đợt, cột **Cảnh báo**, nút Đổi và Huỷ.
- **Danh sách**: nhóm theo ngày; ngày có từ 2 ca được đánh dấu vàng.
- **Lịch tuần** kiểu Google Calendar: 7 cột ngày × 4 hàng ca, nút ‹ Tuần này › để đổi tuần, ca đã đăng ký hiện thành ô màu (bấm ca sắp tới để chọn người thay).
**Cảnh báo:** ô vàng = ngày gác từ 2 ca trở lên; ô đỏ = trùng giờ. Khi đăng ký, hộp thoại xác nhận có khung **⚠ Lưu ý** nếu đã có ca khác cùng ngày (nhắc nếu hai ca liền nhau), dòng danh sách có nhãn "⚠ Cùng ngày", ca trùng giờ bị chặn ("Trùng giờ").

## 3c. Trang Đăng ký ca thi của giảng viên
Ba kiểu xem (nhớ lựa chọn của từng người), cùng có bộ lọc đợt / khoá / ngành:
- **Danh sách** (mặc định): mỗi ca một dòng (Ngày · Ca · Khoá · Ngành · Môn · đã đăng ký/cần · nút Đăng ký). Hiện ca sắp tới còn chỗ ở bất kỳ tổ nào; ứng dụng ưu tiên xếp giảng viên vào chỉ tiêu tổ của họ trước.
- **Bảng theo đợt**: ngày × (ca, khoá-ngành), mỗi ô là số đã đăng ký / tổng số cần của các tổ (đỏ = chưa ai, vàng = một phần, xanh = đủ, tím = của bạn).
- **Bảng giảng viên**: mỗi đợt một bảng giống file mẫu của trường (hàng = giảng viên, dấu X).
**Phía trên các dòng có khung xem trước** (cho danh sách và bảng theo đợt): bấm một ca thì
1. **Lịch gác của bạn**: bảng các ca đã đăng ký, chèn **ca đang chọn** (tô màu) vào đúng vị trí theo thời gian, kèm câu "nằm sau ca … / trước ca … (cách n ngày)", cảnh báo **trùng giờ** và các ca đã có trong cùng ngày;
2. **Chi tiết ngày**: bảng ca × Tổ 1 / Tổ 2 / Tổ 3 của cả ngày (gộp các đợt), ca của bạn trong ngày, danh sách người đã đăng ký ca đang chọn, nút Đăng ký / Huỷ.
Hộp thoại **Xác nhận đăng ký** nêu rõ ngày, ca, giờ có mặt, khoá-ngành, môn và **ca gần nhất trước / sau** ca này.

## 3c1. Đổi ca và huỷ ca
- Trong **Ca của tôi**, bấm **Đổi** và chọn tên một giảng viên thay thế. Không cần nhập lý do hay chờ tổ trưởng duyệt; hệ thống chuyển ca ngay và gửi email cho tổ trưởng của chỉ tiêu tổ đang được lấp đầy.
- Nếu không có người thay, giảng viên có thể **Huỷ**. Chỉ được huỷ trước giờ bắt đầu ca ít nhất 48 giờ; ca sẽ bị bỏ khỏi lịch cá nhân và tổ trưởng nhận email để kiểm tra số người.
- Người thay thế có thể thuộc bất kỳ tổ nào. Danh sách gợi ý ưu tiên giảng viên thuộc tổ phụ trách chỉ tiêu ca.
- Sau khi cập nhật code, dán `firestore.rules` mới vào Firebase và Publish; dán `apps-script/Code.gs` mới vào Apps Script, Save và Deploy Web App bằng **New version**.

## 3d. Admin đăng nhập thế nào, và "vì sao chưa vào được"
Không có trang đăng nhập riêng cho admin: admin là **một tài khoản giảng viên bình thường có vai trò ở cột E của `GiaoVien`** (`x` = quản trị toàn khoa, hoặc `tt1/tt2/tt3` = tổ trưởng). Việc của admin chia hai nơi: trên **Google Sheet** (menu Gác thi: tạo đợt, đồng bộ, xuất mẫu, mail) và trên **web** (Quản lý: thống kê, thêm ca). Để vào web cần đủ 4 thứ:
1. Email có trong tab `GiaoVien` (đúng từng chữ, đúng email dùng để đăng nhập).
2. Đã **tạo đợt thi** (tab `Dot`) và chạy **1. Đồng bộ lên Firebase** ít nhất một lần (lúc đó mới tạo tài khoản và hồ sơ).
3. Cột E ghi vai trò nếu muốn thấy nhóm Quản lý.
4. Đăng nhập bằng email đó và mật khẩu mặc định.
Chưa vào được thì chạy menu **Gác thi → Kiểm tra đăng nhập của một email…**: báo từng điều kiện đã đủ chưa (✔ / ✘) và việc cần làm tiếp.

## 4. Quy trình mỗi đợt thi
1. Tổ trưởng: **Quản lý → Thêm ca thi mới**, đặt tên đợt (trạng thái `SOAN`) rồi nhập lịch. Đợt cũng được ghi vào tab `Dot` trong Sheet.
2. Tổ trưởng từng tổ: nhập ca (cùng một ca thì các tổ tự gộp số của mình vào). Theo dõi ở danh sách "Ca đã thêm", sửa hoặc xoá được khi chưa có ai đăng ký.
3. Admin: đổi trạng thái đợt sang `MO`, kiểm tra hạn chót → Đồng bộ. Thông báo cho GV.
4. GV đăng ký. Tổ trưởng theo dõi ở **Thống kê giảng viên** (bấm tên GV để xem từng ca) và danh sách "Ca còn thiếu người".
5. Hết hạn: admin đổi sang `DONG` → Đồng bộ → **Kéo đăng ký + Xuất MẪU** → nộp.

## 4a. Chuyển sang năm học mới
- Badge trên đầu màn hình hiển thị năm học hiện tại. Tổ trưởng đặt tên đợt mới ngay trong trang nhập ca; đợt sẽ tự thuộc năm học trên badge.
- Khi chốt năm, tổ trưởng mở **Cài đặt → Kết thúc năm học**. Hệ thống tạo Google Sheet thống kê theo giảng viên và ca, gửi liên kết tới `duongthanhtu.dnu@gmail.com`, đặt số ca trước app về 0 và chuyển cấu hình sang năm kế tiếp. Lịch đăng ký cũ vẫn được lưu.
- Danh sách khóa tự tăng một khóa (ví dụ 13–16 thành 14–17), cùng với khóa năm nhất. Tổ trưởng xác nhận trong hộp thoại trước khi chốt.

## 5. Mail
- **Nhắc lịch:** gửi khi ca còn ≤ `nhacTruocGio` (mặc định 18) giờ tới giờ **có mặt**. Giờ bắt đầu nổi bật, giờ có mặt ghi nhỏ. Người gửi hiển thị là **tổ trưởng của GV đó** (tên "Họ tên – Tổ trưởng …") và GV bấm *Trả lời* là gửi tới tổ trưởng; địa chỉ gửi thật vẫn là tài khoản chạy script.
- **Quên mật khẩu:** web gọi Apps Script, script đặt mật khẩu ngẫu nhiên mới trong Firebase và gửi tới đúng email đó (tối đa 1 lần/10 phút cho mỗi email, 80 thư/ngày). Luôn báo "đã gửi" dù email có trong danh sách hay không để không lộ danh sách GV.
- Gmail thường giới hạn ~100 thư/ngày (Workspace ~1.500).

## 6. Xử lý lỗi thường gặp

| Hiện tượng | Nguyên nhân thường gặp |
|---|---|
| "Email hoặc mật khẩu chưa đúng" | Email không khớp `GiaoVien`, hoặc **chưa Đồng bộ** nên chưa có tài khoản. |
| `auth/operation-not-allowed` | Chưa bật Email/Password trong Firebase. |
| Đồng bộ báo lỗi ở phần tài khoản | Chưa đổi GCP project (bước 3.3) hoặc tài khoản chạy script chưa là Owner/Editor của project Firebase. |
| Quên mật khẩu báo "Chưa gửi được" | Chưa Deploy lại Web App bản mới (bước 3.4), hoặc *Who has access* chưa là **Anyone**. |
| Tổ trưởng không thấy tab Quản lý | Cột E chưa ghi `tt1/tt2/tt3` hoặc chưa Đồng bộ; đăng xuất rồi đăng nhập lại. |
| Thêm ca báo "Không lưu được" | Đợt không còn `SOAN`/`MO`, hoặc ca vừa được tổ khác tạo cùng lúc: bấm *Xem trước* rồi thử lại. |
| Trang web vẫn là bản cũ | Bộ nhớ đệm của GitHub Pages: dùng cửa sổ ẩn danh hoặc thêm `?v=2`. |

## 7. Giới hạn đã biết
- Firestore rules **chưa được chạy thử** với Firebase Emulator; hãy thử với 2–3 tài khoản trước khi mở rộng.
- Xoá GV khỏi tab `GiaoVien` chưa tự xoá tài khoản và dữ liệu của họ trên Firebase (cần xoá tay trong Firebase Console).
- "Xoá ca" thực chất đặt số GV cần của tổ mình về 0; ca biến mất khi mọi tổ đều về 0.
- Mật khẩu mặc định chung là điểm yếu cho tới khi GV đổi; web nhắc đổi khi GV còn dùng mật khẩu do khoa cấp.
