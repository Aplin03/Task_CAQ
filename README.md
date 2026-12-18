# TaskBoard — Quản lý công việc phòng ban

> **Trạng thái: DEMO (GĐ 0).** Dữ liệu giả nằm trong file, **không lưu gì cả** — tải lại trang là về mặc định.
> Mục đích của bản này: duyệt bố cục + chốt bộ chỉ số trước khi dựng app thật trên Vercel.

## Chạy thử

**Cách 1 — nhanh nhất:** double-click `index.html` (mở bằng Edge hoặc Chrome).
**Cách 2:** double-click `start.cmd` → trình duyệt tự mở `http://localhost:8779`.

Không cần cài đặt, không cần Internet, không cần quyền admin.

Trang mở ra là **màn đăng nhập**. Bấm một dòng trong khối "Tài khoản demo" để điền nhanh,
hoặc gõ tay — mọi tài khoản demo đều dùng mật khẩu `111`. Xem mục
[Đăng nhập & phân quyền](#đăng-nhập--phân-quyền) bên dưới.

## 7 màn hình

| Màn hình | Nội dung |
|---|---|
| Tổng quan | *chỉ theo dõi* — 4 thẻ số liệu + biểu đồ hoạt động + donut trạng thái + **Công việc thực hiện** (có PIC) + hoạt động gần đây |
| **Bảng việc** | **màn duy nhất được sửa thông tin việc** · lọc / sắp xếp / nhóm theo PIC, nội dung kế hoạch, trạng thái · xuất CSV (đang lọc / toàn bộ) |
| Kanban | 5 cột việc + lọc theo PIC + **kéo thẻ đổi trạng thái** (chỉ trạng thái, có hộp xác nhận) |
| Gantt | *chỉ theo dõi* — hạn gốc (baseline), mũi tên phụ thuộc, đường găng, đường "hôm nay" |
| Ưu tiên | *chỉ theo dõi* — ma trận Eisenhower 4 ô |
| **Kế hoạch** | *chỉ theo dõi* — kế hoạch 1 năm của phòng: mỗi nội dung gập/mở ra danh sách việc phục vụ nội dung đó |
| Cài đặt | dữ liệu nền (nhân sự + tài khoản, nội dung kế hoạch) — **chỉ trưởng phòng / trưởng khối thấy nút này** |

## Giao diện & thao tác

Thiết kế theo mẫu dashboard SaaS (light theme), xanh lá Agris `#00702A` làm màu chính:

- **Sidebar**: chọn phòng ban, ô tìm kiếm (`⌘K`), nav 2 nhóm (Theo dõi · Kế hoạch) có đếm số việc, hồ sơ người dùng ở đáy.
- **Đầu trang**: breadcrumb → lời chào theo giờ → tên màn hình → 2 tab nhanh (Tổng quan · Việc của tôi) → nút **Việc mới**.
- **Thẻ thống kê (Tổng quan)**: nhãn + biểu tượng tròn, số lớn, so sánh với tháng trước (mũi tên xanh/đỏ), cột mini 14 ngày gần nhất.
- **Modal tạo/sửa việc** (không dùng drawer): mở giữa màn hình, nền mờ, ô tên việc lớn, các thuộc tính xếp hàng `icon · nhãn · giá trị`, phần "Thêm chi tiết" gập lại, chân modal có công tắc **Tạo tiếp** + phím tắt `⌘↵`.

**Phím tắt:** `N` tạo việc · `⌘K` tìm kiếm · `⌘↵` lưu · `Esc` đóng modal.

### Chỉ Bảng việc được sửa thông tin công việc

Mọi màn còn lại (Tổng quan · Kanban · Gantt · Ưu tiên · Kế hoạch) là **chỉ theo dõi**, với **một ngoại lệ duy nhất: kéo thẻ trên Kanban để đổi trạng thái**. Cụ thể:

- Bấm một việc ở bất kỳ màn nào ngoài Bảng việc → ô chi tiết mở ở chế độ **chỉ xem**: mọi ô nhập bị khoá, không có nút Lưu, `⌘↵` không ghi gì, nút "Huỷ" đổi thành "Đóng", đầu ô ghi rõ chữ **chỉ xem**. Kanban cũng vậy — bấm thẻ chỉ để xem.
- **Kanban vẫn kéo thẻ sang cột khác để đổi trạng thái.** Đây là thứ duy nhất sửa được ngoài Bảng việc, và nó chỉ đổi *trạng thái*, không đụng tới tên việc, PIC, hạn, tiến độ hay bất kỳ nội dung nào khác.
- **Thả thẻ không ghi ngay — phải xác nhận.** Thẻ thông báo bật lên giữa màn hình, nêu rõ: tên việc + mã + nội dung kế hoạch, PIC, và luồng **trạng thái cũ → trạng thái mới** dạng hai chip màu. Bên dưới liệt kê hệ quả kèm theo, chấm vàng cho thông tin, **⚠ đỏ cho cảnh báo**:
  - sang *Đang làm* lần đầu → ghi hôm nay là ngày bắt tay làm;
  - sang *Xong* → ghi ngày hoàn thành + đẩy tiến độ lên 100%;
  - ⚠ kéo việc đã *Xong* ra chỗ khác → tính vào tỷ lệ làm lại (E2);
  - ⚠ PIC sẽ vượt giới hạn WIP → báo trước con số `n/limit`.
  - Hai nút: **Chấp nhận** (ghi) · **Huỷ** (không ghi gì). Phím `Enter` = Chấp nhận, `Esc` = Huỷ, bấm ra nền mờ cũng là Huỷ. Thả về đúng cột cũ thì không hỏi.
- Hộp xác nhận là **thẻ tự dựng** (`#cfm`, `role="alertdialog"`, z-index 70 nằm trên modal 60) — không dùng `confirm()` của trình duyệt.
- **Ưu tiên không kéo thẻ được nữa** — đổi ô Eisenhower làm trong ô chi tiết ở Bảng việc.
- Tổng quan đã bỏ nút vòng tròn đánh dấu hoàn thành.
- Nút **Việc mới** và phím `N` bấm ở đâu cũng được, nhưng sẽ **tự chuyển sang Bảng việc** rồi mới mở biểu mẫu tạo việc.
- Chốt chặn nằm ở tầng dữ liệu, không chỉ ở giao diện. Có **hai lớp chồng nhau**, phải qua cả hai mới ghi được:
  - **lớp màn hình** — `editView()` → chỉ `table`; `moveStatus()` thêm ngoại lệ cho `kanban`.
  - **lớp vai trò** — `canEditTask(t)` / `canEditField(t, f)` (xem [Đăng nhập & phân quyền](#đăng-nhập--phân-quyền)).
  - `saveModal()` kiểm lại **cả hai** trước khi ghi và bỏ qua từng ô người đó không có quyền, thay vì tin thuộc tính `disabled` của DOM. Gỡ `disabled` bằng DevTools rồi bấm Lưu vẫn không ghi được.

> Đánh đổi đã biết: màn **Ưu tiên** mất chức năng kéo-thả vốn là lý do tồn tại chính của nó; giờ nó là bảng theo dõi phân bổ Eisenhower, không phải công cụ thao tác.

**Không có chú thích hướng dẫn trên màn hình.** Mọi câu giải thích dưới tiêu đề, dòng hướng dẫn thao tác và phụ đề đầu trang đã được gỡ. Thứ duy nhất còn lại là **legend** của biểu đồ: Tổng quan (hoàn thành / tạo mới, donut trạng thái), Gantt (thực tế · hạn gốc · đường găng · hôm nay). Màn Kế hoạch không còn biểu đồ nào. Cách thao tác nằm ở README này, không nằm trên giao diện.

## Động cơ chỉ số (chạy ngầm, không có màn hình riêng)

- **A. Đúng hạn** — A1★ tỷ lệ đúng hạn (OTD) · A2★ đang trễ hạn · A3 độ trượt bình quân · A4 tỷ lệ dời hạn
- **B. Dòng chảy** — B1★ throughput · B2★ cycle time P50/P85 · B3★ WIP · B4★ aging WIP · B5 CFD
- **C. Tải & con người** — C1★ tải tồn theo người · C2 rủi ro người chủ chốt · C3 tuần quá tải
- **D. Giá trị & ưu tiên** — D1★ công sức vào ô Q2 · D2 việc phát sinh · D3 tiến độ nội dung kế hoạch · D4 phân bổ loại việc
- **E. Kỷ luật dữ liệu** — E1 điểm sạch dữ liệu · E2 làm lại · E3 bị chặn · E4 độ chính xác ước lượng · E5 nguyên nhân trễ

**Trang "Chỉ số & Báo cáo" đã được gỡ bỏ theo yêu cầu.** Hàm `computeMetrics()` vẫn còn trong mã vì các màn hình khác cần nó (đường găng ở Gantt, tồn giờ khi nhóm theo PIC ở Bảng việc, tiến độ ở màn Kế hoạch). **Dải "Việc đang trên tay / giới hạn" ở đầu màn Kanban cũng đã gỡ** — giới hạn WIP giờ chỉ xuất hiện đúng lúc cần: dòng ⚠ trong hộp xác nhận khi kéo thẻ làm ai đó vượt limit, và thông báo nổi sau khi ghi. Không còn màn hình nào hiển thị 19 chỉ số này, cũng không còn ô "chọn kỳ" ở đầu trang vì không màn nào dùng tới.

## Trường "Phối hợp" trong biểu mẫu việc

Ô **Phối hợp** (ngay dưới PIC) ghi **bộ phận hoặc người phối hợp**. Cố ý để **gõ tự do**, không phải danh sách chọn sẵn, vì bên phối hợp thường nằm ngoài phòng: phòng ban khác, nhà thầu, người ngoài công ty. Ví dụ: `P. Tài chính, P. Cung ứng` · `Đơn vị đo đạc Minh Phát (ngoài)` · `P. Nhân sự – anh Khoa`.

- Trong mã là `task.coord`; trong `db/schema.sql` là cột `tasks.coordinators text` — **cố ý không phải khoá ngoại**.
- Xuất CSV có cột `phoi_hop`, đứng ngay sau `to`.
- Vì gõ tự do nên **không lọc, không thống kê, không đếm** theo ô này được. Nếu sau này phòng cần báo cáo "việc nào phối hợp với P. Tài chính", phải đổi sang bảng quan hệ — lúc đó nói trước.
- Quyền sửa: **trưởng phòng / trưởng khối**. Nhân viên không sửa được, vì đây là cam kết với bộ phận khác, cùng loại với PIC và hạn. Muốn cho nhân viên sửa thì thêm `'coord'` vào mảng `EMP_FIELDS` trong `index.html` — một dòng, không phải sửa chỗ nào khác.
- Trường `support` (mảng người hỗ trợ) của bản trước đã bỏ: nó chưa bao giờ được điền và không có giao diện nào nhập.

## "Công việc thực hiện" trên Tổng quan

Panel này nằm cạnh "Hoạt động gần đây", chia đôi bề ngang màn hình. Mỗi dòng cho biết **hạn (ngày + thứ) · chấm màu trạng thái · tên việc + nội dung kế hoạch · avatar và tên PIC**.

Lấy mọi việc **đang mở và có hạn**, sắp theo hạn tăng dần, hiện 8 dòng đầu; con số cạnh tiêu đề là tổng số việc thoả điều kiện. Chấm đỏ = đã quá hạn. Bấm một dòng mở ô chi tiết ở chế độ **chỉ xem** (vì đây không phải Bảng việc).

> Bảng **"Việc cần làm hôm nay"** đã bỏ hẳn theo yêu cầu — nó trùng nội dung với panel này. Markup, CSS, hai hàm `todayTasks()` / `renderToday()` và listener của ô lọc đều đã gỡ khỏi mã.

## Kế hoạch

Màn này là **kế hoạch một năm của phòng** (từng mang tên "Mục tiêu quý", rồi "Kế hoạch niên độ"). Mỗi dòng là một **nội dung kế hoạch**; bấm vào dòng để **gập/mở** ra danh sách việc đang phục vụ nội dung đó.

> ℹ️ Trong sidebar, màn **Kế hoạch** nằm trong nhóm cũng tên **Kế hoạch** (cùng Gantt và Ưu tiên) — hai chữ trùng nhau. Muốn hết trùng thì đổi tên nhóm, ví dụ thành "Hoạch định".

**Dòng tiêu đề mỗi nội dung** cho biết: tên nội dung · niên độ (năm) · người phụ trách · số việc · tổng giờ ước lượng, kèm các nhãn `n xong` / `n đang chạy` / `n trễ`, thanh tiến độ và **% hoàn thành** (= số việc xong / tổng việc của nội dung đó). Nội dung chưa có việc nào đang chạy mà cũng chưa xong thì gắn nhãn ⚠ **chưa khởi động**.

**Mở ra** là bảng việc con có 5 cột: chấm màu trạng thái · tên việc + mã & trạng thái · PIC · tiến độ % · hạn (kèm "trễ N ngày" / "còn N ngày" / "đã xong"). Việc đã xong gạch ngang. Sắp theo hạn tăng dần.

Đây vẫn là **màn chỉ theo dõi**: bấm một việc con mở ô chi tiết ở chế độ **chỉ xem**. Trạng thái gập/mở được nhớ lại, nên khi bảng vẽ lại (sau khi sửa dữ liệu nền chẳng hạn) các nội dung đang mở không bị gập hết.

**Đã bỏ biểu đồ Burnup** ("việc hoàn thành luỹ kế theo tuần"). Màn này giờ không còn biểu đồ nào. Hàm vẽ `svgLines()` và `svgStackedArea()` cũng đã gỡ khỏi mã vì không còn nơi nào dùng.

## Đăng nhập & phân quyền

Trang mở ra là màn đăng nhập; chưa đăng nhập thì **không thấy việc nào và không ghi được gì**.
Tài khoản do **admin (trưởng phòng / trưởng khối) cấp** trong màn Cài đặt — không có tự đăng ký.
Phiên **không lưu qua lần tải lại**: F5 là phải đăng nhập lại (demo cố ý không dùng `localStorage`,
để không có mẩu đăng nhập nào nằm lại trên máy).

### Hai thứ khác nhau, đừng trộn

| | Là gì | Ví dụ | Dùng để |
|---|---|---|---|
| **Chức danh** (`role`) | chữ tự do, gõ gì cũng được | "Kỹ sư BVTV", "Thực tập sinh" | hiển thị |
| **Vai trò hệ thống** (`perm`) | 1 trong 3 giá trị cố định | `nhan_vien` · `truong_phong` · `truong_khoi` | **quyết định quyền** |

### Ma trận quyền

| Hành động | Nhân viên | Trưởng phòng | Trưởng khối |
|---|:--:|:--:|:--:|
| Xem việc cả phòng | ✓ | ✓ | ✓ |
| Xem việc phòng khác | – | – | ✓ |
| Tạo việc mới | ✓ (PIC khoá = chính mình) | ✓ | ✓ |
| Sửa việc mình là PIC | ✓ (6 ô, xem dưới) | ✓ mọi ô | ✓ mọi ô |
| Sửa việc người khác | – | ✓ trong phòng | ✓ mọi phòng |
| Đổi PIC / dời hạn | – | ✓ | ✓ |
| Kéo Kanban đổi trạng thái | ✓ việc mình | ✓ | ✓ |
| Vào màn Cài đặt | – | ✓ | ✓ |
| Thêm/xoá tài khoản, sửa dữ liệu nền | – | ✓ trong phòng | ✓ mọi phòng |
| Cấp vai trò **trưởng khối** | – | – | ✓ |

**Sáu ô nhân viên sửa được** trên việc mình là PIC:
`trạng thái` · `tiến độ %` · `giờ thực tế` · `mô tả` · `lý do bị chặn` · `nguyên nhân trễ`.

**Mười ô khoá với nhân viên:**
`tên việc` · `PIC` · `phối hợp` · `ngày bắt đầu` · `hạn` · `ô ưu tiên` · `nội dung kế hoạch` · `loại việc` · `ước lượng giờ` · `phụ thuộc`.

> ⚠️ **Ngoại lệ dễ hiểu nhầm — lúc TẠO MỚI:** nhân viên điền được đủ biểu mẫu (vì đây là việc họ tự khai),
> nhưng ô **PIC bị khoá cứng vào chính họ**. Lưu xong, **mở lại lần sau chỉ còn sửa được 6 ô trên** —
> kể cả hạn mà chính họ vừa đặt. Muốn đổi hạn hay giao cho người khác thì nhờ trưởng phòng.

### Cái gì nhìn thấy, cái gì bị giấu

- Nút **Cài đặt** ở sidebar **biến mất** với nhân viên. Gọi thẳng `setView('settings')` cũng rơi về Tổng quan.
- Mở một việc **không phải của mình** → chế độ **chỉ xem**, ẩn nút Lưu, chân ô chi tiết ghi rõ vì sao.
- Mở việc **của mình** → 9 ô kia hiện **nền xám, viền nét đứt**, con trỏ `không cho phép`; chân ô chi tiết có dòng vàng nhắc sửa được gì.
- Trên **Kanban**, thẻ của người khác **không kéo được** (`draggable="false"`), thẻ của mình kéo bình thường.
- Trưởng phòng **không tự đổi được vai trò của chính mình** (ô bị khoá) và **không cấp được vai trưởng khối** (lựa chọn đó bị bỏ khỏi danh sách).

### Tài khoản demo

Mật khẩu **tất cả** đều là `111`.

| Tên đăng nhập | Người | Vai trò hệ thống |
|---|---|---|
| `mai` | Trần Thị Mai | Nhân viên |
| `hung` | Nguyễn Văn Hùng | Trưởng phòng |
| `dang` | Trương Hải Đăng | Trưởng khối |

Còn `bao` · `ha` · `tri` · `lan` · `tuan` · `vy` đều là nhân viên, cùng mật khẩu.

> ⚠️ **Mật khẩu demo KHÔNG phải bảo mật.** Chúng nằm ngay trong `index.html` (hằng `DEMO_PW`),
> ai mở DevTools (F12) cũng đọc được. Chúng chỉ để thử luồng đăng nhập và thử từng vai trò.
> Phân quyền thật là **RLS ở Postgres**, không phải JavaScript — xem `db/schema.sql`.
> Khi nối Supabase thì xoá `DEMO_PW` và khối "Tài khoản demo" ở màn đăng nhập đi.

### Nhật ký

Mọi dòng trong nhật ký thao tác (nút ⋮ ở đáy sidebar) nay ghi kèm **tên người thao tác** —
đúng thứ bảng `task_events` sẽ lưu thật ở giai đoạn sau.

## Cài đặt — dữ liệu nền

Màn **Cài đặt** (nhóm "Hệ thống" ở sidebar) chỉ hiện với **trưởng phòng và trưởng khối**. Nội dung:

- **Danh sách nhân sự & tài khoản** — họ tên, **tên đăng nhập**, **vai trò hệ thống**, chức danh, tổ, WIP tối đa, năng lực giờ/tuần. Sửa tại chỗ, lưu ngay khi rời ô.
- **Thêm tài khoản** — hàng cuối bảng: họ tên + tên đăng nhập + vai trò + chức danh + tổ + WIP + giờ/tuần. Mật khẩu khởi tạo trong bản demo là `111`.
- **Danh sách nội dung kế hoạch** — tên nội dung, niên độ (năm), người phụ trách.
- **Danh mục cố định trong mã nguồn** — trạng thái việc, loại việc, ô ưu tiên, nhãn nguyên nhân trễ. Chỉ xem; muốn đổi phải sửa mã.

**Mã PIN `111` cũ đã bỏ hẳn.** Mục này nay khoá bằng vai trò, không còn hỏi mã nào.

Ràng buộc để khỏi vỡ dữ liệu: không xoá được nhân sự còn việc đang gắn hoặc đang phụ trách một nội dung kế hoạch, không xoá được chính mình, không xoá được nội dung kế hoạch còn việc, không để trống tên, WIP và giờ/tuần phải lớn hơn 0, không trùng tên, **tên đăng nhập bắt buộc có, không trùng, chỉ gồm chữ thường / số / `.` / `_`**. Đổi tên đăng nhập thì mật khẩu đi theo.

## Lược đồ database — `db/schema.sql`

File SQL để dán vào Supabase SQL Editor ở giai đoạn sau: bảng `blocks` · `departments` ·
`people` · `objectives` · `tasks` · `task_events`, enum `perm_role`, hàm `my_person()` /
`my_perm()` / `my_dept()` / `is_boss()`, policy RLS đúng theo ma trận trên, trigger khoá
`baseline_due_date` và trigger ghi `task_events`.

> ⚠️ **File này CHƯA chạy thử lần nào.** Nó được viết và rà bằng mắt, nhưng chưa từng được áp
> lên một database thật, nên đừng coi là "đã kiểm thử". Bộ kiểm thử nằm ở **`db/rls-tests.sql`**
> (11 khối, tự báo PASS/FAIL) — chạy trên một project **nháp**, đừng chạy trên dữ liệu thật.

### Đợt rà 18/12/2026 — 6 lỗi đã vá

Rà bằng mắt trước khi file chạm database thật. Chưa chạy, nên đây là **kết quả đọc mã, không phải kết quả kiểm thử**:

| # | Lỗi | Hậu quả nếu để nguyên |
|---|---|---|
| 1 | `guard_employee_fields` dùng danh sách **cấm** 10 ô | ~20 cột còn lại mở toang: nhân viên sửa được `done_date`, `due_changes`, `reopen_count`, `deleted`, `code`. Đổi sang danh sách **cho phép** 6 ô |
| 2 | `done_date` client tự gửi | **Phá chỉ số OTD**: gửi ngày lùi lại là việc trễ thành đúng hạn. Khoá hạn gốc mà thả ngày hoàn thành thì coi như không khoá. Nay `started_date` · `done_date` · `due_changes` · `reopen_count` do trigger tính |
| 3 | `tasks.code` unique **toàn cục** | Phòng thứ hai không tạo nổi việc đầu tiên vì T-001 đã có. Nay unique **theo phòng** |
| 4 | FK `pic_id` / `owner_id` là `on delete set null` | README hứa "không xoá được nhân sự còn việc" nhưng DB lại âm thầm bỏ rơi việc. Nay `on delete restrict` |
| 5 | `service_role` bị trigger coi là nhân viên | Mọi thao tác của Edge Function / script nhập liệu lĩnh lỗi "bạn là nhân viên". Nay thoát sớm khi `my_person()` null |
| 6 | Quy trình kiểm thử mục 9 dùng `set local` ngoài giao dịch | **Nguy nhất**: ngoài transaction `set local` không có tác dụng, test chạy dưới quyền chủ bảng vốn bỏ qua RLS → cả 15 phép thử "đạt" giả. Nay `db/rls-tests.sql` bọc `begin`/`rollback` và **khối 0 kiểm chính bộ đồ nghề** trước |

Hệ quả cho app ở GĐ 3: client **thôi gửi** `done_date`, `started_date`, `due_changes`, `reopen_count` — database tự tính. Gửi cũng bị ghi đè.

Nợ còn lại, chưa sửa vì quá sâu: `depends_on` là mảng **mã việc** dạng `text[]`, không phải khoá ngoại sang `tasks.id`; mã việc đổi là phụ thuộc đứt mà không ai biết.
>
> ⚠️ **`service_role` key không bao giờ được nằm trong `index.html`.** Trang web chỉ cầm
> `SUPABASE_URL` + `anon key`. Việc "admin tạo tài khoản và đặt mật khẩu" bắt buộc chạy trong
> Supabase Edge Function (key nằm phía server).
>
> ℹ️ **Đăng nhập bằng email công ty — chốt 18/12/2026, đổi so với bản trước.**
> Bản trước lách chuyện "Supabase Auth không có tên đăng nhập" bằng domain giả
> `<username>@taskboard.local`. Nay nhân sự đã có email công ty thật nên bỏ hẳn cách lách đó:
> người dùng gõ **thẳng email** ở ô đăng nhập, app gọi `signInWithPassword(email, password)`,
> không tra cứu gì.
>
> **Được gì:** quên mật khẩu và đổi mật khẩu chạy được ngay — email thật nhận được mail, còn
> `.local` thì không, và đó đúng là lý do bản trước không làm nổi hai chức năng này. Cũng không
> phải mở hàm tra `username → email` gọi được *trước* khi đăng nhập, vốn là đường cho người ngoài
> dò ra danh sách email nhân sự.
>
> **Mất gì:** trái yêu cầu cũ "người dùng chỉ thấy tên đăng nhập". `people.username` vẫn còn
> nhưng từ nay chỉ là **tên hiển thị ngắn** trong app. Cột mới `people.email` là bản sao của
> `auth.users.email` để màn Cài đặt hiển thị được — hai chỗ lệch nhau thì `auth.users` thắng.

## Hai quy tắc quan trọng nhất

1. **Hạn gốc (`baseDue`) ghi một lần, không bao giờ sửa.** Dời hạn vẫn được nhưng bị đếm (`dueChanges`). Không có nó thì ai cũng dời hạn rồi báo "đúng hạn".
2. **Mỗi việc đúng 1 PIC.** Người hỗ trợ ghi riêng. "Ai cũng chịu trách nhiệm" = không ai chịu trách nhiệm.

## Cách kiểm thử nhanh

1. Mở `index.html` trên Edge/Chrome (hoặc `start.cmd`). Màn đăng nhập hiện ra — gõ sai mật khẩu một lần để xem câu báo lỗi, rồi bấm dòng **Nguyễn Văn Hùng** trong khối tài khoản demo và bấm **Đăng nhập**.
2. Bấm lần lượt 7 mục ở sidebar, rồi thử 2 tab trên đầu trang.
3. Đang đứng ở **Kanban**, nhấn phím **N** → app tự nhảy sang Bảng việc rồi mới mở biểu mẫu tạo việc. Bỏ trống tên, bấm "Tạo việc" → phải hiện lỗi đỏ dưới ô.
4. Điền tên + chọn PIC + hạn, bật công tắc **Tạo tiếp**, bấm `⌘↵` (hoặc Ctrl+Enter) → tạo xong mở ngay biểu mẫu trống kế tiếp.
5. Ở **Tổng quan**: đổi "30 ngày gần nhất" → "12 tuần gần nhất" (biểu đồ vẽ lại) · bấm một dòng trong chú giải donut → nhảy sang Bảng việc đã lọc theo trạng thái đó · bấm một dòng trong "Công việc thực hiện" → modal mở ở chế độ **chỉ xem**, không có nút Lưu. Kiểm luôn: mỗi dòng phải có **tên PIC** bên phải, và panel này nằm **ngang hàng** với "Hoạt động gần đây".
6. **Kanban**: chọn một người ở ô **lọc PIC** → bảng chỉ còn việc của người đó, nhãn bên cạnh đổi thành `n/tổng việc`, số đếm từng cột cập nhật theo, cột rỗng hiện "Trống". Chọn "— chưa gán —" → ra đúng việc chưa có PIC. Chọn lại "Tất cả PIC" để bỏ lọc.
7. **Kanban**: kéo 1 thẻ sang cột khác → thẻ xác nhận bật lên, nêu "trạng thái cũ → mới". Bấm **Huỷ** → không đổi gì. Kéo lại, bấm **Chấp nhận** → trạng thái đổi, nhật ký ghi lại. Kéo một việc của Võ Minh Trí vào *Đang làm* → thẻ xác nhận hiện ⚠ "sẽ ôm 5/3 việc — vượt giới hạn WIP".
8. **Kanban**: kéo một thẻ từ cột **Xong** ra cột khác → thẻ xác nhận phải hiện dòng ⚠ đỏ "tính vào tỷ lệ làm lại". Nhấn `Esc` để huỷ.
9. Bấm thẳng vào một thẻ Kanban (không kéo) → modal mở ở chế độ **chỉ xem**.
10. **Ưu tiên**: thử kéo 1 thẻ sang ô Eisenhower khác → phải không kéo được.
11. **Gantt**: đổi Phóng to ngày/tuần/tháng, kéo 1 thanh ngang → thanh đứng yên, ngày không đổi.
12. **Kế hoạch**: màn mở ra là 5 nội dung gập sẵn, **không có biểu đồ nào**. Bấm một nội dung → xổ ra bảng việc con (tên việc · PIC · tiến độ % · hạn). Bấm một việc con → modal **chỉ xem**. Để nguyên nội dung đang mở rồi sang màn khác và quay lại → vẫn mở.
13. **Bảng việc**: mở 1 việc → sửa tên, dời hạn, bấm Lưu → được. Mở lại việc đó → modal hiện chip "đã dời hạn 1 lần" và "lệch +N ngày". Gõ bất kỳ chữ gì vào ô **Phối hợp** (kể cả tên ngoài công ty, có dấu phẩy) → lưu và mở lại vẫn còn nguyên.
14. **Bảng việc**: bấm "⤓ CSV đang lọc" và "⤓ CSV toàn bộ" → mở bằng Excel, tiếng Việt không lỗi font.
15. **Phân quyền — đăng xuất** (nút mũi tên ở đáy sidebar) rồi đăng nhập lại bằng `mai` / `111`:
    - sidebar **không còn** nút Cài đặt;
    - mở một việc của Mai ở Bảng việc → tên việc, PIC, hạn, ước lượng… xám và viền nét đứt, chỉ còn trạng thái / tiến độ / giờ thực tế / mô tả / lý do chặn / nguyên nhân trễ gõ được; chân ô chi tiết có dòng vàng nhắc;
    - mở một việc của người khác → **chỉ xem**, không có nút Lưu;
    - sang Kanban: thẻ của Mai kéo được, thẻ người khác không;
    - nhấn **N** → biểu mẫu tạo việc mở ra, ô PIC khoá sẵn vào Trần Thị Mai.
16. Đăng nhập lại bằng `dang` / `111` (trưởng khối) → có đủ mọi quyền của trưởng phòng, và trong Cài đặt danh sách vai trò có thêm lựa chọn **Trưởng khối**.
17. F12 → Console phải sạch, không dòng đỏ nào.

## Những gì bản demo CHƯA có

- Không lưu dữ liệu (chưa có Supabase, chưa deploy). Đăng nhập chạy hoàn toàn trong trình duyệt, mật khẩu nằm trong file.
- Chưa có đổi mật khẩu, quên mật khẩu, khoá tài khoản sau N lần sai — việc của Supabase Auth ở GĐ 3.
- Giao diện **nhiều phòng ban** chưa làm (chọn phòng, xem gộp theo khối). Dữ liệu và `schema.sql` đã chừa sẵn cột `dept`/`block`; demo chỉ có 1 phòng `d1` thuộc 1 khối `k1`.
- CFD và cycle time quá khứ đang **suy ra từ mốc ngày**, chưa có nhật ký sự kiện thật (GĐ 4).
- Không còn màn hình báo cáo chỉ số; nếu sau này cần, dựng lại từ `computeMetrics()` đã có sẵn.
- Chưa có bình luận, tệp đính kèm, nhắc việc, giao diện điện thoại.
- Font đang dùng font hệ thống; bản thật sẽ bundle Be Vietnam Pro.
- Ô tìm kiếm ở sidebar chỉ lọc theo tên/mã việc, chưa có tìm kiếm toàn văn.
- Nhật ký "Hoạt động gần đây" là dữ liệu mồi + thao tác trong phiên; GĐ 4 mới lấy từ lịch sử thật.

## Lộ trình tiếp theo

GĐ 1 chốt mô hình dữ liệu + tài liệu → GĐ 2 lên Vercel bản tĩnh → GĐ 3 Supabase (dữ liệu thật + đăng nhập) → GĐ 4 chỉ số từ lịch sử thật → GĐ 5 hoàn thiện.

Việc cụ thể còn lại cho GĐ 3, đã chuẩn bị sẵn ở lượt này:

1. Áp `db/schema.sql` lên một project Supabase **nháp**, rồi chạy `db/rls-tests.sql` — từng khối một, bắt đầu từ **khối 0**. Khối 0 hỏng thì dừng: mọi khối sau sẽ cho kết quả giả.
2. Tạo trưởng phòng đầu tiên bằng tay (mục 8 trong `schema.sql`).
3. Viết Edge Function `admin-create-user` để màn Cài đặt tạo được tài khoản thật.
4. Thay `DEMO_PW` + `doLogin()` trong `index.html` bằng `supabase.auth.signInWithPassword`, và xoá khối "Tài khoản demo" ở màn đăng nhập.
