# TaskBoard — Quản lý công việc phòng ban

> **Trạng thái: GĐ 3 — chạy trên dữ liệu thật.** Chế độ demo đã bị gỡ bỏ hoàn toàn: trong
> `index.html` không còn một dòng dữ liệu giả hay một mật khẩu nào. Mọi dữ liệu đến từ Postgres
> của Supabase, đăng nhập bằng email công ty, và **ai thấy gì / ai sửa được gì là do RLS quyết
> định**, không phải do JavaScript trong trang.

## Chạy

Cần đúng ba thứ: một project Supabase đã áp `db/schema.sql`, một file `config.js`, và `start.cmd`.

```
copy config.example.js config.js     # rồi điền url + anonKey vào config.js
start.cmd                            # mở http://localhost:8779
```

`url` và `anonKey` lấy ở Supabase → **Project Settings → API**.

> **Phải mở qua `start.cmd`. Double-click thẳng vào `index.html` sẽ không chạy.**
> Trình duyệt chặn đọc file cạnh trang khi mở bằng `file://` (CORS, origin `null`), nên
> `config.js` và `vendor/supabase-js.js` đều không tới nơi. Mở sai cách thì màn đăng nhập nói
> rõ phải làm gì; không có `config.js` thì báo "Thiếu cấu hình". Cả hai trường hợp đều khoá ô
> nhập, không để ai gõ mật khẩu vào một màn hình chắc chắn không nhận.

> **`config.js` nằm trong `.gitignore`, cố ý.** anon key không phải mật khẩu — trình duyệt nào
> cũng thấy nó — nhưng thứ duy nhất đứng giữa người cầm key và dữ liệu của phòng là RLS. Repo
> này công khai, nên nguyên tắc là: **chỉ điền key sau khi `db/rls-tests.sql` xanh hết 11 khối.**

> **Không có mạng thì không chạy được, và không còn đường lui.** Thư viện nay nằm trong repo nên
> không cần mạng để nạp, nhưng dữ liệu vẫn ở Supabase. Trước đây bản demo offline gánh việc đó;
> nay nó đã bị gỡ. Cần trình bày khi không có mạng thì phải lấy lại bản demo từ lịch sử git
> (commit trước `26ab4cf`), không phải từ file hiện tại.

### Kiểm thử

Bốn bộ, kiểm bốn thứ khác hẳn nhau. **Không bộ nào thay thế bộ nào.**

| Lệnh | Kiểm cái gì | Cần gì |
|---|---|---|
| `test.cmd` | Giao diện + ánh xạ dữ liệu, trên Chromium thật | không cần gì |
| `test-build.cmd` | **Bản deploy**: `node build.js` ra đúng thứ gì | Node |
| `test-rls.cmd` | Người lạ cầm anon key thì thấy được gì | `config.js` đã điền key |
| `db/rls-tests.sql` | **Lõi của RLS**: nhân viên đã đăng nhập sửa được gì | SQL Editor của Supabase |

`test.cmd` — 161 phép thử trên **Chromium thật** (Playwright), không cần Supabase: nạp dữ liệu giả
**đúng hình dạng PostgREST trả về** rồi gọi thẳng các hàm thật, vẽ cả 7 màn hình và đọc Console.
Cách cài và danh sách từng khối: [`test/README.md`](test/README.md).

`test-build.cmd` — 41 phép thử trên **bản deploy**, không phải bản chạy ở máy. Lý do phải có bộ
riêng: `test.cmd` tự viết `config.js` của riêng nó rồi xoá đi, nên cái `config.js` **thật sự được
deploy** — cái do `build.js` sinh từ biến môi trường — không hề được trình duyệt nào đọc thử. Bộ
này chạy `build.js` với key giả (đúng hình dạng JWT, `role = anon`, không gọi mạng), phục vụ
`public/` y nguyên, rồi mở bằng Chromium thật và kiểm `window.TASKBOARD_CONFIG` đúng từng ký tự,
client Supabase dựng lên được, không file nào 404. Kiểm luôn `public/` **không lọt** `db/`,
`test/`, `supabase/`, `.git`, và kiểm `build.js` **thoát mã 1** khi cấu hình sai — thiếu biến,
hoặc key có `role = service_role`.

`test-rls.cmd` — gọi **thẳng REST API** của Supabase bằng đúng một anon key, không token đăng nhập
nào, và đòi **mọi bảng phải trả về rỗng**. Đây là câu hỏi quan trọng nhất của một repo công khai:
anon key nằm trong trình duyệt của mọi người dùng, ai mở F12 cũng chép được.

> **Ba bộ tự động không kiểm được phần lõi của RLS.** `test.cmd` và `test-build.cmd` nhét dữ liệu
> thẳng vào bộ nhớ trình duyệt nên chỉ nói "giao diện có chặn", không nói "database có chặn".
> `test-rls.cmd` chỉ
> kiểm phía ngoài: người **chưa đăng nhập** thì không thấy gì. Câu hỏi khó hơn — nhân viên **đã
> đăng nhập** có sửa được cột khoá không, trigger có đếm đúng `due_changes` không, hạn gốc có bị
> sửa được không — chỉ `db/rls-tests.sql` trả lời được, và phải chạy trong SQL Editor.

### Đường ghi: database quyết định, không phải trình duyệt

Mọi thao tác sửa đều gửi lên Postgres **trước**, rồi lấy **dòng DB trả về làm sự thật** và vẽ lại
màn hình từ đó (`syncTask()` trong `index.html`). Lý do: `done_date`, `due_changes`, `reopen_count`,
`progress` khi xong và việc khoá `baseline_due_date` đều do **trigger** `tasks_apply_rules()` quyết
định — chép lại cái logic đó bằng JavaScript là cách chắc chắn nhất để hai bên lệch nhau.

Ghi hỏng (RLS từ chối, mất mạng, ràng buộc khoá ngoại) → app **đọc lại toàn bộ từ Postgres rồi vẽ
lại**, chứ không giữ lại thay đổi trên màn hình. Thà thấy thao tác của mình biến mất kèm thông báo
đỏ, còn hơn nhìn một con số mà database không hề có.

Hai thứ còn chưa nối:

- **Thêm nhân sự chỉ tạo hồ sơ, chưa tạo tài khoản đăng nhập** (`people.user_id` để null). Người đó
  gán việc được ngay nhưng chưa vào được app. Tạo tài khoản phải tạo `auth.users`, việc đó cần
  `service_role` key — thứ tuyệt đối không được có mặt trong trình duyệt. Nó nằm ở Edge Function
  `supabase/functions/admin-create-user`, **chưa triển khai**.
- **Xoá việc** chưa có trên giao diện (lược đồ dùng xoá mềm `deleted`). Hiện chỉ chuyển sang *Đã huỷ*.

## Thư viện ngoài & CSP

Thư viện `supabase-js` **nằm trong repo**, không tải từ CDN: [`vendor/supabase-js.js`](vendor/supabase-js.js),
ghim cứng **2.120.1**, giống từng byte với tarball npm chính chủ. Nguồn gốc, cả hai hash và cách
nâng cấp: [`vendor/README.md`](vendor/README.md).

Trước đây `index.html` làm thế này:

```js
await import('https://esm.sh/@supabase/supabase-js@2');
```

Ba vấn đề cộng lại: `@2` là một **dải** chứ không phải một bản, nên hôm nay và tuần sau có thể là
hai file khác nhau; **không có SRI, không có CSP**, trình duyệt nhận gì thì chạy nấy; và đoạn mã
đó chạy **trên chính trang có ô mật khẩu**. esm.sh bị chiếm là mật khẩu nhân viên có thể bị lấy —
RLS không cứu được, vì kẻ tấn công sẽ có đúng token đăng nhập thật. Thêm nữa, esm.sh sập là app
chết.

Kèm theo đó, [`vercel.json`](vercel.json) đặt CSP:

```
default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data:; font-src 'self'; connect-src 'self' https://*.supabase.co;
base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'
```

Hai dòng quan trọng nhất: `script-src 'self'` — không trang nào ngoài chính nó nạp nổi mã vào
đây; `connect-src` — kể cả có lỗ hổng, dữ liệu cũng không gửi đi đâu khác được ngoài Supabase.

### `script-src`: đã gỡ `'unsafe-inline'`

Trước đây toàn bộ app là **một thẻ `<script>` nội tuyến** trong `index.html`, nên CSP buộc phải
mở `'unsafe-inline'` — mà mở nó thì `script-src` gần như mất hết tác dụng chống XSS, vì kẻ
chèn được mã vào trang chỉ cần chèn thẳng một thẻ `<script>` nội tuyến là chạy.

Nay 2.232 dòng đó nằm ở [`app.js`](app.js), `index.html` chỉ còn `<script src="app.js">`, và
`script-src` rút gọn đúng bằng `'self'`. Trang không có một handler `onclick="..."` nào — đã
đếm, bằng 0 — nên không có gì vỡ.

Hai phép thử canh cho chuyện này khỏi lặng lẽ quay lại:
`B20` (không còn thẻ `<script>` nội tuyến) và `B20b` (không có handler `on...=`). Cả hai đã
được **thử phá có chủ đích** để chắc là chúng hỏng được thật, chứ không phải điều kiện luôn đúng.

> **`style-src` thì `'unsafe-inline'` vẫn còn, và đây là điểm yếu còn lại.** `index.html` có
> **105 thuộc tính `style="..."`** — độ dài thanh tiến độ, vị trí thanh Gantt, những thứ tính
> theo dữ liệu. Gỡ `'unsafe-inline'` ở đây là phải viết lại cả phần vẽ đó. Chưa làm, và lợi ích
> nhỏ hơn hẳn so với `script-src`: CSS nội tuyến không chạy được mã. Phép thử `B17b` chốt lại
> hiện trạng này, để ngày nào gỡ được thì biết là mình đã gỡ thật.

`connect-src` dùng `https://*.supabase.co` chứ không ghi thẳng mã project, để mã project không
phải nằm trong repo công khai. Nới một chút so với ghi đích danh, nhưng vẫn chặn đúng thứ cần
chặn: gửi dữ liệu sang tên miền của kẻ tấn công.

## Logo

| File | Dùng ở đâu |
|---|---|
| `logo.png` | 360×134, nền trong suốt — màn đăng nhập và đầu sidebar |
| `favicon.png` | 180×180 — tab trình duyệt và biểu tượng khi lưu về màn hình chính |

Cả hai sinh ra từ ảnh logo CAQ gốc: nền trắng đục được loang từ mép vào để thành trong suốt
(**loang từ mép**, không quét cả ảnh — lòng trong của chữ Q cũng màu trắng và là một phần thiết
kế, quét cả ảnh sẽ đục thủng nó), cắt viền thừa, rồi giảm xuống bảng màu 8-bit: 9 KB và 4 KB thay
vì 58 KB và 26 KB, mắt thường không phân biệt được.

`favicon.png` cắt riêng chữ **Q** — nhồi cả "CAQ" vào ô 16×16 thì không ai đọc nổi. Vòng tròn chữ
Q bị chữ A che một phần trong ảnh gốc nên mép trái hơi khuyết; có file logo dạng SVG hoặc bản
chỉ-biểu-tượng thì làm lại sẽ gọn hơn.

Thay logo: đè hai file này rồi chạy `test-build.cmd`. **Đừng** đổi tên file, vì
`index.html` và mảng `COPY` trong `build.js` đều gọi đúng hai tên đó.

## Deploy lên Vercel

Repo này không có `package.json`, không framework, không phụ thuộc gói nào. Vercel chỉ cần chạy
một bước build bằng Node thuần, đã khai trong [`vercel.json`](vercel.json):

| Cài đặt | Giá trị |
|---|---|
| Framework Preset | **Other** |
| Build Command | `node build.js` |
| Output Directory | `public` |
| Install Command | *(để trống)* |

### Hai biến môi trường bắt buộc

Vercel → **Settings → Environment Variables**, thêm cho cả ba môi trường (Production / Preview /
Development):

| Tên | Lấy ở đâu |
|---|---|
| `SUPABASE_URL` | Supabase → Project Settings → API → *Project URL* |
| `SUPABASE_ANON_KEY` | Supabase → Project Settings → API → *anon / public* |

> ⛔ **`service_role` key tuyệt đối không được đặt vào đây.** Key đó bỏ qua sạch RLS, mà
> `build.js` đưa thẳng giá trị này vào trình duyệt của mọi người. `build.js` có giải mã payload
> JWT và **dừng build** nếu `role` khác `anon` — nhưng đó là lưới an toàn cuối, không phải chỗ để
> thử vận may.

Thiếu một trong hai biến thì **build đỏ và dừng hẳn**, cố ý như vậy: build đỏ thì nhìn thấy ngay,
còn deploy ra một trang trắng báo "Thiếu cấu hình" thì phải có người mở mới biết.

### `build.js` làm đúng hai việc

1. Chép **đúng** `index.html`, `app.js`, `logo.png`, `favicon.png`, `vendor/supabase-js.js` vào `public/`. Repo còn có `db/*.sql`,
   `test/`, `supabase/`, `*.cmd` — không việc gì phải phục vụ chúng qua web, dù repo vốn đã công
   khai. Thêm file mới cho giao diện thì **nhớ thêm vào mảng `COPY`** trong `build.js`, nếu không
   bản deploy sẽ thiếu file mà máy mình vẫn chạy ngon, vì ở máy file nằm ngay cạnh `index.html`
   — kiểu hỏng chỉ lòi ra sau khi deploy. Khối B2/B3b/B10a của `test-build.cmd` canh đúng chỗ này.
2. Sinh `public/config.js` từ hai biến trên, nên anon key **không nằm trong repo**.

Xem trước bản deploy ở máy:

```
set SUPABASE_URL=https://....supabase.co
set SUPABASE_ANON_KEY=eyJ...
node build.js
cd public && python -m http.server 8779
```

### Còn phải làm trên Supabase sau khi deploy

Supabase → **Authentication → URL Configuration**, thêm domain Vercel vào **Redirect URLs**, và
đặt **Site URL**. Chưa làm thì đăng nhập bằng mật khẩu vẫn chạy (app không dùng magic link), nhưng
mọi luồng cần email — đặt lại mật khẩu, xác minh — sẽ trỏ về `localhost`.

## 7 màn hình

| Màn hình | Nội dung |
|---|---|
| Tổng quan | *chỉ theo dõi* — **lọc theo PIC hoặc xem cả phòng** + 4 thẻ số liệu + biểu đồ hoạt động + donut trạng thái + **Công việc thực hiện** (có PIC) + hoạt động gần đây |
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

> Ô này **không còn chữ gợi ý trong khung nhập** (theo yêu cầu 18/12/2026). Nhãn "Phối hợp" bên trái đã đủ; mấy ví dụ trên giữ ở README này. Phép thử `G13` canh để chữ gợi ý không lặng lẽ quay lại.

- Trong mã là `task.coord`; trong `db/schema.sql` là cột `tasks.coordinators text` — **cố ý không phải khoá ngoại**.
- Xuất CSV có cột `phoi_hop`, đứng ngay sau `to`.
- Vì gõ tự do nên **không lọc, không thống kê, không đếm** theo ô này được. Nếu sau này phòng cần báo cáo "việc nào phối hợp với P. Tài chính", phải đổi sang bảng quan hệ — lúc đó nói trước.
- Quyền sửa: **trưởng phòng / trưởng khối**. Nhân viên không sửa được, vì đây là cam kết với bộ phận khác, cùng loại với PIC và hạn. Muốn cho nhân viên sửa thì thêm `'coord'` vào mảng `EMP_FIELDS` trong `index.html` — một dòng, không phải sửa chỗ nào khác.
- Trường `support` (mảng người hỗ trợ) của bản trước đã bỏ: nó chưa bao giờ được điền và không có giao diện nào nhập.

## Trường "Phụ thuộc" — chọn theo TÊN, lưu theo MÃ

Trước đây ô này là một khung chữ, phải tự gõ `T-001, T-002`. Mã việc khó nhớ, nên nay nó là **dropdown liệt kê tên các việc trong phòng**, chọn xong hiện thành thẻ có nút `×` để bỏ.

**Người dùng thấy tên, database vẫn lưu mã.** `tasks.depends_on` vẫn là `text[]` chứa `'T-001'`, và Gantt lẫn đường găng vẫn dựng đồ thị theo mã. Lưu theo tên thì chỉ cần ai đó đổi tên một việc là mọi việc trỏ tới nó đứt hết liên kết — mã việc thì không bao giờ đổi.

Danh sách chỉ gồm việc **cùng phòng**, bỏ chính nó, bỏ việc đã chọn rồi, bỏ việc đã xoá mềm.

> **Hệ quả: tên việc phải khác nhau trong cùng một phòng.** Hai việc trùng tên thì dropdown hiện ra hai dòng y hệt, chọn dòng nào cũng không biết mình vừa chọn việc nào.
>
> So trùng có bỏ khoảng trắng thừa và không phân biệt HOA/thường — `"  Họp   GIAO BAN "` và `"họp giao ban"` bị coi là một.
>
> Giao diện chặn khi bấm Lưu (`uniqueTitleErr`), nhưng **JavaScript không phải hàng rào**: ai gọi thẳng REST API vẫn ghi trùng được. Hàng rào thật là chỉ mục unique ở Postgres — chạy [`db/patch-04-ten-viec-duy-nhat.sql`](db/patch-04-ten-viec-duy-nhat.sql). File đó có khối soi trước để xem đang trùng những gì, và không chịu dựng chỉ mục khi dữ liệu còn trùng.
>
> Hàm `normTitle()` trong `app.js` phải khớp đúng cách patch-04 chuẩn hoá trong SQL; lệch nhau là giao diện cho lưu mà database từ chối. Phép thử `G19` canh chỗ này.

Việc bị xoá mất thì thẻ của nó **hiện đỏ kèm chữ "không còn"** chứ không tự biến mất — tự bỏ hộ là âm thầm sửa dữ liệu của người ta. Bấm `×` rồi lưu lại thì mới mất.

## Lọc theo PIC trên Tổng quan

Ô chọn ở đầu màn **Tổng quan**: mặc định `Cả phòng ban` (y như trước khi có ô này), chọn một người thì **toàn bộ** 4 thẻ số liệu, biểu đồ hoạt động, donut trạng thái và danh sách "Công việc thực hiện" đều tính lại cho riêng người đó. Có thêm lựa chọn `— việc chưa gán ai —`.

Vì 4 thẻ số chỉ ghi "Tổng số việc", "Trễ hạn"… mà không ghi "của ai", nên khi đang lọc, màn hình hiện thêm một dòng: *"Mọi số liệu dưới đây chỉ tính \<tên\>."*

> Bộ lọc này **chỉ ảnh hưởng màn Tổng quan**. `computeMetrics()` cố ý không bị đụng tới, vì nó còn nuôi đường găng ở Gantt, tồn giờ ở Bảng việc và tiến độ ở màn Kế hoạch — lọc ở đó là ba màn kia đổi theo mà không ai yêu cầu. Phép thử `H6` canh đúng chỗ này.

Người đang được lọc mà biến mất (bị xoá, đổi phòng, đăng nhập tài khoản khác) thì ô tự trả về cả phòng, thay vì hiện 0 việc mà không nói vì sao.

## Công việc định kỳ

Việc lặp đều — kiểm tra vườn hằng tuần, báo cáo hằng tháng, rà soát hằng quý — khai **chu kỳ**
một lần trong ô *Chu kỳ* của biểu mẫu việc. Từ đó mỗi khi sắp tới kỳ sau, app **gợi ý** tạo việc.

| Chu kỳ | Cộng thêm | Gợi ý trước |
|---|---|---|
| Tuần | 7 ngày | 2 ngày |
| 2 tuần | 14 ngày | 3 ngày |
| Tháng | 1 tháng | 5 ngày |
| Quý | 3 tháng | 10 ngày |
| Năm | 1 năm | 15 ngày |

Báo trước theo từng chu kỳ chứ không một con số chung: nhắc việc hằng năm trước 2 ngày thì vô
dụng, mà nhắc việc hằng tuần trước 15 ngày thì chuông lúc nào cũng sáng và người ta thôi nhìn nó.

### App KHÔNG tự sinh việc

Nó chỉ gợi ý. Gợi ý hiện ở **hai chỗ**: nhóm *Việc định kỳ* (tông xanh, xếp cuối) trong chuông
Nhắc việc, và nút **"↻ Tạo việc kỳ sau"** trong hộp sửa của chính việc đó. Bấm vào là mở **đúng
biểu mẫu tạo việc quen thuộc**, đã điền sẵn — xem lại rồi bấm Lưu. Không có dòng nào vào database
mà không qua tay người thật.

> Sinh sẵn cả 52 kỳ một lúc thì Gantt đầy việc chưa ai nhận, và sửa mẫu về sau không ảnh hưởng
> những dòng đã sinh — hai cái dở cùng lúc. Gợi ý từng kỳ tránh được cả hai.

**Chép sang kỳ mới:** tên (gắn nhãn kỳ mới), PIC, kế hoạch, loại việc, phối hợp, ưu tiên, ước
lượng giờ, chu kỳ. Khoảng cách bắt đầu → hạn giữ nguyên như kỳ trước.
**Cố ý không chép:** trạng thái, tiến độ, giờ thực tế, mô tả, phụ thuộc, lý do bị chặn, nguyên
nhân trễ — chép mấy thứ đó là mang lịch sử của kỳ cũ sang kỳ mới.

### Tên việc tự gắn nhãn kỳ

| Chu kỳ | Hậu tố | Ví dụ |
|---|---|---|
| tuần, 2 tuần | ` — Tuần WW/YYYY` | `Kiểm tra sâu bệnh — Tuần 03/2027` |
| tháng | ` — TMM/YYYY` | `Báo cáo sản lượng — T01/2027` |
| quý | ` — Qn/YYYY` | `Rà soát định mức — Q1/2027` |
| năm | ` — YYYY` | `Kiểm kê tài sản — 2027` |

Nhờ nhãn này mà 52 việc cùng tên gốc vẫn khác tên nhau, nên chỉ mục unique của
[`db/patch-04`](db/patch-04-ten-viec-duy-nhat.sql) không chặn, và ô **Phụ thuộc** phân biệt được
các kỳ — đó đúng là lý do tên việc được bắt phải duy nhất.

Số tuần theo **ISO-8601**, nên *năm của tuần* không phải lúc nào cũng là năm trên lịch: 31/12/2029
nằm trong `Tuần 01/2030`. Phép thử `J12b` canh chỗ này.

Hàm `tenGoc()` cắt hậu tố cũ trước khi gắn hậu tố mới, nếu không kỳ thứ ba sẽ mang tên
`… — Tuần 03/2027 — Tuần 04/2027`. Regex cố ý khít nên `Kế hoạch 2027` hay `Báo cáo lô B3` không
bị đụng tới (`J14`).

### Cộng kỳ: kẹp về ngày cuối tháng

`31/01 + 1 tháng = 28/02`, không phải 03/03. `new Date(y, m+1, 31)` của JavaScript tự tràn sang
tháng sau; để nó tràn thì việc "cuối tháng" sẽ bò dần sang đầu tháng sau qua từng kỳ. Hàm
`congThang()` kẹp lại, và `J6`/`J7`/`J8` canh đúng chỗ đó.

### Dừng một chuỗi

Mở **kỳ mới nhất** của chuỗi, đặt ô Chu kỳ về *— không lặp —*, lưu. Không có ngày kết thúc, không
có nút "bỏ qua kỳ này" — muốn bỏ một kỳ thì đơn giản là không bấm gợi ý.

> Phải xoá trên **kỳ mới nhất**. `goiYDinhKy()` cố ý **không** lọc theo chu kỳ lúc gom nhóm: lọc
> ở đó thì kỳ vừa tắt rơi khỏi nhóm, kỳ cũ hơn lên làm mốc, và chuỗi vẫn gợi ý tiếp — tức là cái
> nút dừng không dừng được gì. Phép thử `J21` canh đúng chỗ này.

### Phạm vi và quyền

Gợi ý chỉ hiện với **PIC của kỳ mới nhất**, không phân biệt chức vụ — cùng luật với mọi nhắc việc
khác. Ô Chu kỳ là ô của sếp: nó nằm trong `FIELD_EL` nên `lockFields()` tự khoá với nhân viên, và
dưới database thì `guard_employee_fields()` chặn vì `recur` không nằm trong danh sách 6 ô nhân
viên được sửa. Hai lớp, dùng lại cơ chế sẵn có, không viết luật quyền thứ hai.

### Cần chạy trên database

[`db/patch-07-viec-dinh-ky.sql`](db/patch-07-viec-dinh-ky.sql) — thêm `tasks.recur` và
`tasks.recur_group`, ràng buộc giá trị, chỉ mục, và **nạp lại `log_task_event()`** để nhật ký ghi
được hai cột mới. Chưa chạy patch này thì ô Chu kỳ lưu không được.

## Nhắc việc — chuông góc phải

Chuông nằm cuối thanh trên cùng, cạnh nút **Việc mới**. Số đỏ trên chuông là số việc
đang cần người đang đăng nhập làm gì đó. **Bằng 0 thì không hiện số** — bắt người ta
đọc một con số 0 là làm phiền vô ích.

Bấm chuông ra bảng thả xuống, chia ba nhóm theo mức độ, mỗi nhóm tối đa 5 dòng; dư thì
có dòng *"xem tất cả N việc"* mở sang Bảng việc đã lọc sẵn. Bấm một dòng thì bảng đóng
lại và **card gọn hiện ra bên phải, song song với tab đang xem** chứ không che lên nó.
Card đó **chỉ để xem**; muốn sửa thì bấm **Mở việc** để bật đúng hộp sửa sẵn có.

`Escape` đóng theo lớp: bảng chuông trước, rồi hộp sửa, rồi card gọn. Bấm ra ngoài cũng
đóng bảng chuông. Màn hẹp dưới 1200px thì card nổi lên như ngăn kéo bên phải, vì chen
thêm cột nữa là `#content` bị bóp còn vài trăm pixel.

### Nguyên tắc: chỉ nhắc cái người xem SỬA ĐƯỢC

Hai luật phạm vi, cài thẳng trong `computeAlerts()`:

1. **Chỉ việc mình là PIC** — không phân biệt chức vụ. Trưởng khối cũng chỉ thấy việc
   của chính mình, không thấy việc người khác.
2. **Chỉ ô mình sửa được.** Mỗi luật khai một ô cần điền; luật chỉ phát khi
   `canEditField(task, field)` đúng với người đang xem. Dùng lại đúng hàm phân quyền
   của phần sửa việc, không dựng bảng quyền thứ hai để rồi hai nơi lệch nhau.

> **Hệ quả đã biết, không phải lỗi:** `hygieneMiss()` đòi PIC · hạn · kế hoạch · ước
> lượng giờ, mà cả bốn ô này đều nằm ngoài `EMP_FIELDS`. Nên với **nhân viên**, luật
> `thieu_thong_tin` không phát gì cả; nó chỉ hiện với trưởng phòng/khối trên việc chính
> họ làm PIC. Đó đúng là điều đã chốt ("ẩn ô họ không sửa được") — ghi ra đây để sau
> không ai tưởng là hỏng.

### Ngưỡng — gom một chỗ trong `ALERT_CFG`

| Khoá | Mặc định | Nghĩa |
|---|---|---|
| `sapDenHan` | 3 ngày | còn bao nhiêu ngày thì coi là sắp đến hạn |
| `tienDoThap` | 50 % | dưới mức này thì sắp đến hạn là đáng lo |
| `quaHanLau` | 7 ngày | quá hạn bao lâu thì nhắc riêng một lần nữa |
| `chanLau` | 5 ngày | bị chặn bao lâu thì nhắc leo thang |
| `dangLam0SauNgay` | 2 ngày | bắt tay làm bao lâu mà tiến độ vẫn 0 % |

Ngưỡng là hằng số trong mã, **chưa** cho chỉnh trong màn Cài đặt.

### 11 luật

| Mã | Mức | Khi nào phát | Ô cần điền |
|---|---|---|---|
| `qua_han_chua_ly_do` | đỏ | quá hạn mà chưa ghi nguyên nhân trễ | `delayTag` |
| `qua_han_lau` | đỏ | quá hạn > `quaHanLau` ngày **và đã có** nguyên nhân | — |
| `chan_chua_ly_do` | đỏ | `Bị chặn` mà chưa ghi lý do | `blockedReason` |
| `chan_lau` | đỏ | bị chặn > `chanLau` ngày **và đã có** lý do | — |
| `han_hom_nay` | cam | hạn đúng hôm nay, tiến độ ≥ `tienDoThap` | — |
| `sap_den_han` | cam | hạn trong `sapDenHan` ngày tới, tiến độ ≥ `tienDoThap` | — |
| `sap_han_tien_do_thap` | cam | hạn trong `sapDenHan` ngày tới mà tiến độ < `tienDoThap` | `progress` |
| `thieu_thong_tin` | vàng | mỗi ô `hygieneMiss()` còn trống → **một dòng cho mỗi ô** | ô tương ứng |
| `dang_lam_0` | vàng | `Đang làm`, tiến độ 0 %, bắt tay > `dangLam0SauNgay` ngày | `progress` |
| `xong_100_chua_done` | vàng | tiến độ 100 % mà trạng thái chưa `Xong` | `status` |
| `done_chua_gio` | vàng | đã `Xong` mà chưa điền giờ thực tế | `act` |

Ba cặp luật cố ý **loại trừ nhau** để một việc không đếm hai lần trên chuông:
`qua_han_lau` đòi đã có `delayTag`, `chan_lau` đòi đã có `blockedReason`, và hai luật
sắp-đến-hạn đòi tiến độ ≥ `tienDoThap` để không chồng lên `sap_han_tien_do_thap`.

### Ngoại lệ duy nhất của phạm vi: việc mồ côi

| Mã | Khi nào | Ai nhận |
|---|---|---|
| `thieu_pic` | việc còn mở mà **chưa gán PIC** | mọi trưởng phòng / trưởng khối |

Việc không có PIC thì không ai là PIC của nó, nên luật "chỉ nhắc PIC" sẽ bỏ sót đúng lúc
cần chú ý nhất. Đây là chỗ duy nhất một người thấy nhắc việc không thuộc về mình.

### Không có nút "đã đọc"

Nhắc việc **tự mất khi dữ liệu được sửa**: sửa xong → `renderAll()` chạy → `computeAlerts()`
tính lại → dòng đó biến mất và số trên chuông giảm. Không có cơ chế gì thêm.

Làm nút ẩn thì phải thêm bảng trong database, hoặc dùng `localStorage` — mà cái sau mỗi
máy một kiểu, ẩn ở máy này sang máy kia lại thấy. Tự dọn thì không bao giờ lệch với sự thật.

Chuông **không gửi gì ra ngoài** — không email, không Notification API. CSP hiện tại
(`connect-src 'self' https://*.supabase.co`) cũng đã chặn sẵn, và đó là chủ ý.

> Chức năng này **không đụng lược đồ database, không thêm bảng, không đổi câu truy vấn**.
> Toàn bộ tính từ dữ liệu app đã có trong bộ nhớ.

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
Tài khoản do **admin (trưởng phòng / trưởng khối) cấp** trong màn Cài đặt — giao diện không có chỗ tự đăng ký.

> ⚠️ **Nhưng database thì đang cho tự đăng ký.** Hỏi `GET /auth/v1/settings` của chính dự án ngày
> 18/12/2026 ra `"disable_signup": false`. anon key nằm trong trình duyệt của mọi người dùng và repo
> này công khai, nên bất kỳ ai cũng gọi thẳng `/auth/v1/signup` được — không cần qua giao diện.
> Câu "không có tự đăng ký" trước đây trong tài liệu này là **sai so với cấu hình thật**.
>
> Người tự đăng ký **không đọc được** việc, nhân sự hay nội dung kế hoạch: mấy policy đó đều qua
> `in_my_scope()`, mà hàm này trả về `false` khi không có dòng `people` nào khớp. Nhưng họ vẫn:
> đọc sạch danh sách **khối và phòng ban** (hai policy đó để `using (true)`), bơm rác vào
> `auth.users`, và đốt hạn ngạch gửi mail xác nhận.
>
> **✅ ĐÃ XỬ LÝ (18/12/2026).** Đã tắt **"Allow new users to sign up"** trên Dashboard;
> `test-rls.cmd` nay ra **21/21**, khối F chuyển sang PASS. Chỗ hở đã đóng: không ai tự tạo
> được tài khoản nữa, nên `blocks_read`/`departments_read` để `using (true)` chỉ còn lộ tên
> phòng ban cho **người đã có tài khoản** — tức là nhân sự thật, không phải vấn đề.
>
> [`db/patch-01-siet-doc-phong-khoi.sql`](db/patch-01-siet-doc-phong-khoi.sql) vẫn nằm đó
> nhưng **không còn gấp**: nay nó chỉ là lớp phòng xa, phòng trường hợp tự đăng ký bị bật lại
> hoặc có tài khoản cũ còn sót. Áp lúc nào cũng được, không áp cũng không sao.
> Kiểm xem đã áp chưa:
>
> ```sql
> select tablename, policyname, qual from pg_policies
>  where schemaname = 'public' and policyname in ('blocks_read', 'departments_read');
> ```
>
> Còn thấy `true` là chưa áp. Áp rồi thì `departments_read` ra `in_my_scope(id)`.
Phiên **không lưu qua lần tải lại**: F5 là phải đăng nhập lại (`persistSession: false` — cố ý không
dùng `localStorage`, để không có mẩu đăng nhập nào nằm lại trên máy dùng chung).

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
`tên việc` · `PIC` · `phối hợp` · `ngày bắt đầu` · `hạn` · `ô ưu tiên` · `kế hoạch` · `loại việc` · `ước lượng giờ` · `phụ thuộc`.

> ⚠️ **Ngoại lệ dễ hiểu nhầm — lúc TẠO MỚI:** nhân viên điền được đủ biểu mẫu (vì đây là việc họ tự khai),
> nhưng ô **PIC bị khoá cứng vào chính họ**. Lưu xong, **mở lại lần sau chỉ còn sửa được 6 ô trên** —
> kể cả hạn mà chính họ vừa đặt. Muốn đổi hạn hay giao cho người khác thì nhờ trưởng phòng.

### Cái gì nhìn thấy, cái gì bị giấu

- Nút **Cài đặt** ở sidebar **biến mất** với nhân viên. Gọi thẳng `setView('settings')` cũng rơi về Tổng quan.
- Mở một việc **không phải của mình** → chế độ **chỉ xem**, ẩn nút Lưu, chân ô chi tiết ghi rõ vì sao.
- Mở việc **của mình** → 9 ô kia hiện **nền xám, viền nét đứt**, con trỏ `không cho phép`; chân ô chi tiết có dòng vàng nhắc sửa được gì.
- Trên **Kanban**, thẻ của người khác **không kéo được** (`draggable="false"`), thẻ của mình kéo bình thường.
- Trưởng phòng **không tự đổi được vai trò của chính mình** (ô bị khoá) và **không cấp được vai trưởng khối** (lựa chọn đó bị bỏ khỏi danh sách).

### Tài khoản

Đăng nhập bằng **email công ty + mật khẩu**, do Supabase Auth giữ (đã băm). Trang web không so
mật khẩu, không giữ bản sao nào, và **không lưu phiên**: tải lại trang là phải đăng nhập lại
(`persistSession: false`) — cố ý, để không có token nào nằm lại trên máy dùng chung.

Tài khoản đầu tiên tạo bằng tay theo mục 8 trong `db/schema.sql`. Những tài khoản sau đáng ra
dùng Edge Function `admin-create-user` — **đã viết nhưng chưa triển khai**, nên hiện phải làm
bằng SQL.

> **Cấp tài khoản mới gồm HAI nửa, làm thiếu một nửa là không đăng nhập được.**
>
> 1. Authentication → Users → tạo email + mật khẩu. Nhớ tick **Auto Confirm User**.
> 2. Nối dòng `auth.users` đó vào hồ sơ trong `people` — tức điền `people.user_id`.
>
> Tạo xong nửa 1 mà quên nửa 2 là tình huống hay gặp nhất, vì Dashboard không hề nhắc.
> Chạy [`db/patch-05-gan-ho-so-nhan-su.sql`](db/patch-05-gan-ho-so-nhan-su.sql): khối 1 chẩn
> đoán, khối 2 nối hồ sơ có sẵn, khối 3 tạo hồ sơ mới, khối 4 xác nhận email hộ.
>
> **Nối, đừng tạo mới**, nếu trong `people` đã có dòng của người đó: hồ sơ cũ đang giữ mọi
> việc đã gán cho họ. Tạo dòng thứ hai là bỏ lại toàn bộ số việc đó ở một hồ sơ không ai
> đăng nhập vào được. Khối 1b của patch-05 in sẵn cột `so_viec_dang_gan` để thấy cái giá.

Đăng nhập xong app còn chặn thêm hai trường hợp, vì cả hai đều dẫn tới một màn hình trống mà
người dùng không hiểu vì sao:

- `auth.users` **không gắn dòng `people` nào** → báo "chưa được gắn hồ sơ nhân sự" rồi đăng xuất.
  (`my_person()` null thì RLS không cho thấy gì cả — app trống trơn chứ không phải app hỏng.)
- `people.active = false` → báo tài khoản bị khoá rồi đăng xuất.

> Mọi lệnh kiểm quyền trong `index.html` chỉ để **giao diện** khỏi mời người ta bấm một nút chắc
> chắn hỏng. Hàng rào thật là RLS ở Postgres. Thêm một lệnh kiểm vào JavaScript không làm hệ thống
> an toàn hơn; bỏ một policy ở `db/schema.sql` thì có.

### Nhật ký

Mọi dòng trong nhật ký thao tác (nút ⋮ ở đáy sidebar) nay ghi kèm **tên người thao tác** —
đúng thứ bảng `task_events` sẽ lưu thật ở giai đoạn sau.

## Cài đặt — dữ liệu nền

Màn **Cài đặt** (nhóm "Hệ thống" ở sidebar) chỉ hiện với **trưởng phòng và trưởng khối**. Nội dung:

- **Danh sách nhân sự & tài khoản** — họ tên, **tên đăng nhập**, **vai trò hệ thống**, chức danh, tổ, WIP tối đa, năng lực giờ/tuần. Sửa tại chỗ, lưu ngay khi rời ô.
- **Thêm nhân sự** — hàng cuối bảng: họ tên + tên đăng nhập + vai trò + chức danh + tổ + WIP + giờ/tuần. Tạo ra **hồ sơ nhân sự, chưa phải tài khoản đăng nhập** (`people.user_id` để null): gán việc được ngay, nhưng chưa vào được app. Cấp tài khoản cần Edge Function `admin-create-user`, chưa triển khai.
- **Danh sách nội dung kế hoạch** — tên nội dung, niên độ (năm), người phụ trách.
- **Danh mục cố định trong mã nguồn** — trạng thái việc, loại việc, ô ưu tiên, nhãn nguyên nhân trễ. Chỉ xem; muốn đổi phải sửa mã.

Mục này khoá bằng **vai trò hệ thống**, không hỏi mã PIN nào.

Ràng buộc để khỏi vỡ dữ liệu: không xoá được nhân sự còn việc đang gắn hoặc đang phụ trách một nội dung kế hoạch, không xoá được chính mình, không xoá được nội dung kế hoạch còn việc, không để trống tên, WIP và giờ/tuần phải lớn hơn 0, không trùng tên, **tên đăng nhập bắt buộc có, không trùng, chỉ gồm chữ thường / số / `.` / `_`**. Mấy ràng buộc này có cả ở giao diện lẫn ở `db/schema.sql`; database mới là nơi chặn thật, nên xoá hụt ở màn hình thì vẫn bị `on delete restrict` chặn lại.

`tên đăng nhập` nay chỉ còn là **tên hiển thị ngắn**, không phải thứ dùng để đăng nhập — đăng nhập bằng email ở `auth.users`, màn hình này không chạm tới được.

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

1. Chạy `start.cmd`. Màn đăng nhập hiện ra — gõ sai mật khẩu một lần để xem câu báo lỗi (phải là "Email hoặc mật khẩu không đúng", KHÔNG được nói rõ sai cái nào), rồi đăng nhập bằng tài khoản trưởng phòng / trưởng khối thật.
   Kiểm luôn hai đường hỏng: đổi tên `config.js` đi → phải báo "Thiếu cấu hình" và khoá ô nhập; double-click thẳng `index.html` → phải báo "Không tải được thư viện Supabase".
   Tên phòng ở sidebar và ở thẻ góc trên phải là tên phòng lấy từ database, không phải chữ cứng.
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
15. **Phân quyền — đăng xuất** (nút mũi tên ở đáy sidebar) rồi đăng nhập lại bằng một tài khoản `nhan_vien`:
    - sidebar **không còn** nút Cài đặt;
    - mở một việc của Mai ở Bảng việc → tên việc, PIC, hạn, ước lượng… xám và viền nét đứt, chỉ còn trạng thái / tiến độ / giờ thực tế / mô tả / lý do chặn / nguyên nhân trễ gõ được; chân ô chi tiết có dòng vàng nhắc;
    - mở một việc của người khác → **chỉ xem**, không có nút Lưu;
    - sang Kanban: thẻ của Mai kéo được, thẻ người khác không;
    - nhấn **N** → biểu mẫu tạo việc mở ra, ô PIC khoá sẵn vào Trần Thị Mai.
16. Đăng nhập lại bằng tài khoản `truong_khoi` → có đủ mọi quyền của trưởng phòng, và trong Cài đặt danh sách vai trò có thêm lựa chọn **Trưởng khối**.
16b. **Kiểm đường ghi thật**: sửa một việc rồi bấm Lưu → F5 → thay đổi vẫn còn (nếu mất, nghĩa là chỉ ghi vào bộ nhớ). Dời hạn một việc → chip "đã dời hạn N lần" phải tăng đúng, vì con số đó do trigger trong Postgres đếm chứ không phải trình duyệt. Đang là nhân viên mà sửa được một ô bị khoá → đó là **lỗ hổng RLS**, ghi lại và sửa ở `db/schema.sql`.
17. F12 → Console phải sạch, không dòng đỏ nào (một dòng 404 của `config.js` chỉ xuất hiện khi thiếu file đó — lúc chạy đúng thì không có). Nhật ký thao tác (nút ⋮ đáy sidebar) không được có dòng "GHI HỎNG" hay "Promise vỡ không ai bắt".

## Những gì CHƯA có

- **Tạo tài khoản đăng nhập từ màn Cài đặt** — cần Edge Function `admin-create-user`, đã viết nhưng chưa triển khai. Hiện chỉ thêm được hồ sơ nhân sự chưa có tài khoản.
- **Đổi mật khẩu / quên mật khẩu / khoá sau N lần sai** — Supabase Auth có sẵn, chưa gắn vào giao diện.
- **Xoá việc** — lược đồ dùng xoá mềm (`deleted`) nhưng giao diện chưa có nút; hiện chỉ chuyển sang *Đã huỷ*.
- **Nhiều phòng ban trên giao diện** (chọn phòng, xem gộp theo khối). Dữ liệu, RLS và `schema.sql` đã chạy đúng theo phòng rồi; chỉ thiếu nút chuyển phòng.
- **`depends_on` là mảng MÃ việc, không phải khoá ngoại.** Trong database nó là `text[]` chứa `'T-001'`, không ràng buộc gì tới `tasks.id`. Xoá một việc thì mấy việc phụ thuộc nó vẫn trỏ vào mã không còn. Giao diện xử lý được (tra theo mã, xem `taskOfCode()`; thẻ của việc đã mất hiện màu đỏ kèm chữ "không còn" chứ không tự biến mất), nhưng đây là **nợ kỹ thuật** — sửa thì phải đổi lược đồ sang bảng nối `task_deps`.
- **CFD và cycle time quá khứ** vẫn suy ra từ mốc ngày. Bảng `task_events` nay đã ghi thật (trigger `log_task_event`), nhưng chỉ số chưa đọc từ đó (GĐ 4).
- Chưa có bình luận, tệp đính kèm, giao diện điện thoại.
- **Nhắc việc chỉ hiện việc của chính mình.** Sếp chưa xem được nhắc việc của cả phòng
  để đôn đốc — đó là lựa chọn có chủ đích cho bản này, không phải thiếu sót.
- Nhóm "trì trệ & quá tải" (lâu không ai cập nhật, vượt giới hạn WIP) chưa làm; nó cần
  nạp thêm cột `updated_at`, tức đổi câu truy vấn.
- Font đang dùng font hệ thống; bản thật sẽ bundle Be Vietnam Pro.
- Ô tìm kiếm ở sidebar chỉ lọc theo tên/mã việc, chưa có tìm kiếm toàn văn.
- Đổi tên phòng ban phải làm bằng SQL, giao diện chưa có chỗ sửa (xem `db/patch-03-doi-ten-phong.sql`).
- **Tên việc trùng thì database từ chối, nhưng lỗi trả về là lỗi Postgres thô.** Giao diện đã
  chặn trước bằng `uniqueTitleErr()` nên người dùng bình thường không chạm tới, chỉ ai gọi
  thẳng REST API mới thấy. Chưa dịch lỗi đó sang tiếng người.

## Lộ trình tiếp theo

GĐ 1 chốt mô hình dữ liệu + tài liệu → GĐ 2 lên Vercel bản tĩnh → **GĐ 3 Supabase (đang ở đây)** → GĐ 4 chỉ số từ lịch sử thật → GĐ 5 hoàn thiện.

Trạng thái GĐ 3:

| | |
|---|---|
| Áp `db/schema.sql` lên project Supabase | ✅ xong |
| Tạo tài khoản đầu tiên bằng tay (mục 8) | ✅ xong |
| Nạp dữ liệu mẫu `db/seed-dev.sql` | ✅ xong — 2 nhân sự, 6 việc, 7 dòng nhật ký |
| Dọn 6 việc mẫu khỏi database chạy thật | ✅ xong — [`db/patch-02-don-seed.sql`](db/patch-02-don-seed.sql) (†) |
| Đặt Site URL + Redirect URLs trên Supabase | ✅ xong (†) |
| Chạy `db/rls-tests.sql` | ✅ **cả 11 khối 0→10 qua**, không khối nào ném FAIL |
| Viết Edge Function `admin-create-user` | ✅ viết xong, ⏳ chưa triển khai |
| Nối `index.html` vào dữ liệu thật, bỏ demo | ✅ xong |
| Kiểm thử giao diện trên Chromium thật (`test.cmd`) | ✅ 161/161 đạt |
| Kiểm anon key không đọc được gì (`test-rls.cmd`) | ✅ **21/21 đạt** |
| Tắt tự đăng ký trên Dashboard | ✅ xong — `disable_signup = true` |
| Áp `db/patch-01-siet-doc-phong-khoi.sql` | ⬜ chưa — không còn gấp sau khi tắt tự đăng ký |
| Đăng nhập thật + ghi thật về Postgres | ✅ đã chạy được |
| Bước build cho Vercel (`build.js` + `vercel.json`) | ✅ xong |
| Kiểm bản deploy trên Chromium thật (`test-build.cmd`) | ✅ 41/41 đạt |
| Deploy lên Vercel | ✅ xong — https://quanlycongvieccaq.vercel.app |
| Gỡ phụ thuộc CDN, ghim `supabase-js` vào repo | ✅ xong — 2.120.1, hash đối chiếu được |
| CSP chặn script bên ngoài | ✅ xong — đã kiểm là **chặn thật**, không chỉ có header |
| Gỡ `'unsafe-inline'` khỏi `script-src` | ✅ xong — tách mã ra [`app.js`](app.js) |
| Đổi tên phòng sang "Phòng Quản lý & Giám sát CAQ" | ✅ xong — [`db/patch-03-doi-ten-phong.sql`](db/patch-03-doi-ten-phong.sql) (†) |
| Phụ thuộc chọn theo tên thay vì gõ mã việc | ✅ xong — giao diện |
| Tên việc duy nhất trong phòng | ✅ xong — chỉ mục unique ở Postgres, [`db/patch-04-ten-viec-duy-nhat.sql`](db/patch-04-ten-viec-duy-nhat.sql) (†) |
| Lọc theo PIC trên Tổng quan | ✅ xong |
| Nhắc việc — chuông + card gọn | ✅ xong — 11 luật, đã thử phá |
| Đưa nhắc việc + lọc PIC lên bản chạy thật | ✅ xong — `b969e66`, đã kiểm trên domain thật |
| Công việc định kỳ (tuần/2 tuần/tháng/quý/năm) | ✅ mã xong, ⬜ **chưa chạy** [`db/patch-07`](db/patch-07-viec-dinh-ky.sql) |

> **(†)** Hai dòng này đánh dấu xong theo **báo cáo của người dùng**, không phải do tôi kiểm. Cả
> hai đều nằm ngoài tầm kiểm chứng từ bên ngoài: Site URL không có endpoint công khai nào đọc
> được, còn số việc trong database thì RLS chặn và tôi không giữ mật khẩu tài khoản nào.

Việc kế tiếp, theo đúng thứ tự:

1. **Chạy [`db/patch-03-doi-ten-phong.sql`](db/patch-03-doi-ten-phong.sql)** để đổi tên phòng trên database đang chạy. `db/schema.sql` đã sửa sẵn tên mới nhưng dòng insert ở đó là `on conflict do nothing`, nên chạy lại schema **không** đổi tên hàng đã có — chỉ có tác dụng với database cài mới.
2. **Chạy [`db/patch-04-ten-viec-duy-nhat.sql`](db/patch-04-ten-viec-duy-nhat.sql)** để Postgres thật sự chặn việc trùng tên. Chưa chạy thì mới chỉ có JavaScript chặn, mà JavaScript không phải hàng rào. Chạy khối 1 trước để xem dữ liệu hiện có đang trùng những gì.
3. Triển khai Edge Function `admin-create-user` để Cài đặt cấp được tài khoản thật. Hiện mỗi tài khoản mới phải làm **hai bước tay**: tạo user trong Dashboard, rồi chèn một dòng vào `public.people`. Quên bước hai thì người đó đăng nhập được mà không thấy gì.
4. Tạo thêm một tài khoản `truong_phong` để khối 7 của `rls-tests.sql` phủ được cả nhánh "trưởng phòng không cấp nổi vai trò trưởng khối". **Chừng nào chưa có, đừng đọc "ĐẠT" của khối 7 thành "đã phủ hết".**
5. Áp [`db/patch-01-siet-doc-phong-khoi.sql`](db/patch-01-siet-doc-phong-khoi.sql) — siết thêm quyền đọc tên phòng/khối. Không còn gấp sau khi đã tắt tự đăng ký, nhưng vẫn nên làm.
6. Gói **Hobby** của Vercel, theo điều khoản, dành cho dự án cá nhân/phi thương mại — đây là công cụ nội bộ của công ty. Đây là việc của bạn quyết, không phải việc kỹ thuật.
