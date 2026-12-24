# Kiểm thử

Ba bộ, kiểm ba thứ khác hẳn nhau. Cả ba đều **không thay thế** `db/rls-tests.sql`.

| Lệnh | Kiểm cái gì | Cần gì |
|---|---|---|
| `test.cmd` | Giao diện + ánh xạ dữ liệu, trên Chromium thật | không cần gì |
| `test-build.cmd` | **Bản deploy**: `node build.js` ra đúng thứ gì | Node trên PATH, hoặc `set NODE=...` |
| `test-rls.cmd` | **Người lạ cầm anon key thì thấy được gì** | `config.js` có `url` + `anonKey` |

---

## `test.cmd` — giao diện

174 phép thử, chạy trên **Chromium thật** qua Playwright. Không cần Supabase: nó nạp
dữ liệu giả **đúng hình dạng PostgREST trả về** vào trang rồi gọi thẳng các hàm thật.

Lần đầu phải cài (một lần, không cần quyền admin):

```
winget install --id Python.Python.3.12 --scope user
python -m pip install playwright
python -m playwright install chromium
```

## Nó kiểm cái gì

| Khối | Nội dung |
|---|---|
| A | Thiếu `config.js` → báo "Thiếu cấu hình", khoá ô nhập, không có lỗi JS |
| B | Có `config.js` → script chạy trọn, tạo được client Supabase, không còn dấu vết demo |
| C | `mapTask`/`mapPerson`/`mapObj` + vẽ cả 7 màn hình trên dữ liệu kiểu PostgREST |
| D | `diffRow`/`taskToRow`/`nextTaskCode` — chỉ gửi cột thật sự đổi |
| E | Chặn quyền ở lớp hiển thị |
| F | Ghi hỏng thì lỗi ném ra ngoài, không nuốt lặng |
| G | Card công việc: ô **Phụ thuộc** chọn theo TÊN mà lưu bằng MÃ · nhãn "Kế hoạch" · ô Phối hợp không còn chữ gợi ý · tên việc phải duy nhất trong phòng · ô Phụ thuộc bị khoá đúng cách (cả dropdown lẫn nút ×, kể cả khi vẽ lại) |
| H | Tổng quan: lọc theo PIC · `— việc chưa gán ai —` · PIC biến mất thì tự trả về cả phòng · **bộ lọc không lan sang màn khác** |
| J | Công việc định kỳ: cộng kỳ có kẹp ngày cuối tháng (`J1`–`J8`) · nhãn kỳ ISO-8601 và `tenGoc()` (`J9`–`J14b`) · luật gợi ý + ngưỡng + phạm vi + dừng chuỗi (`J15`–`J23`) · giao diện (`J24`–`J28`) · **`TASK_COLS` khớp `mapTask()`** (`J30`) |
| I | Nhắc việc: 11 luật một-một (`I1`–`I10`) · **phạm vi** (`I11`–`I16`) · chuông/bảng/card gọn qua DOM (`I17`–`I26`) · nhắc tự biến mất sau khi sửa (`I27`–`I29`) · Console sạch (`I30`) |
| K | Gantt: thanh ngày tháng và cột tên việc **đứng yên khi cuộn** — cuộn dọc, cuộn ngang, cuộn cả hai (`K1`–`K7`) · thanh ngày nằm trên các thanh việc (`K8`) · sticky thật chứ không phải `fixed` (`K9`) · nền đục (`K9b`)

### Khối K — vì sao đọc CSS không đủ

`.ghead` trong `index.html` có `position:sticky;top:0` từ lâu, nhưng `renderGantt()` lại đặt
`style="height:30px;position:relative"` **nội tuyến** lên chính phần tử đó. Style nội tuyến
luôn thắng selector class, nên thanh ngày tháng **chưa bao giờ** dính — mà mở file CSS ra
thì vẫn thấy `sticky` nằm đó, tưởng là xong. Chỉ đo `getComputedStyle()` mới thấy `relative`.

Vì thế khối K không đọc CSS. Nó **cuộn thật** rồi đo `getBoundingClientRect()`:

| | trước khi sửa | sau khi sửa |
|---|---|---|
| cột tên việc, sau khi cuộn 400px | `+1px` | `+1px` |
| thanh ngày tháng, sau khi cuộn 400px | **`−399px`** | `+1px` |

`K1` tồn tại vì 6 việc × 44px không chạm `max-height:66vh`, tức `#gwrap` **không có thanh
cuộn** — đo "dính khi cuộn" trên một khung không cuộn được thì phép thử nào cũng xanh mà
không chứng minh gì. Khối K nhân bản lên 46 việc và kéo một việc ra +120 ngày để có cả hai
chiều cuộn, rồi `K1` canh rằng điều đó thật sự xảy ra.

> Khối K đã **thử phá có chủ đích** 3 lần: đặt lại `position:relative` nội tuyến → 5 phép thử
> đỏ (`K3`, `K4`, `K5`, `K7`, `K8`); đổi `sticky` thành `fixed` trong CSS → `K9` bắt được bằng
> bề rộng (`thanh: 0` so với `cha: 3588`) trong khi `K4` vẫn xanh đúng như phải thế; bỏ
> `background` của `.ghead` → chỉ `K9b` đỏ, vì `elementFromPoint` ở `K8` không nhìn thấy
> sự trong suốt.

> Khối G và H đã được **thử phá có chủ đích**: cho bộ lọc Tổng quan lan sang
> `computeMetrics()`, cho dropdown hiện mã thay vì tên, bỏ lọc việc đã chọn, bỏ khoá
> nút ×. Cả bốn đều bị bắt. Riêng `G20b`/`G21` vẫn đạt khi bỏ khoá nút × — đúng như
> phải thế, vì lần vẽ ĐẦU có đường khoá khác lo; chỗ hở nằm ở lần vẽ LẠI, và `G20c`
> mới là phép thử canh nó. Ba phép thử này phủ ba đường khác nhau, không trùng nhau.

### Khối I — vài điểm cần biết khi sửa về sau

Khối I **nạp lại dữ liệu từ đầu** trước khi chạy, vì khối H cố ý **xoá một người** khỏi
`people` để thử tình huống PIC biến mất. Bỏ dòng nạp lại đó thì khối I đổ ngay với
`TypeError: Cannot read properties of undefined`.

13 việc giả `AL-*` dựng bằng **ngày tương đối**, qua đúng hàm `D(n)` của app, chứ không
viết ngày cứng. Ngày cứng thì bộ thử tự mục theo thời gian: hôm nay đạt, sang tháng sau
"quá hạn 4 ngày" thành "quá hạn 34 ngày" và luật khác phát.

Phần kiểm phạm vi (`I11`–`I16`) là phần quan trọng nhất: nhân viên **không** thấy việc
người khác, **không** thấy nhóm thiếu-thông-tin (vì cả 4 ô đều khoá với họ), trưởng khối
cũng **chỉ** thấy việc mình là PIC, và việc chưa gán PIC thì **chỉ** sếp thấy.

### Khối J — ba bài học đắt

**Một lần thử phá thất bại, và nó đẻ ra `J30`.** Bỏ `recur, recur_group` khỏi `TASK_COLS` mà
cả bộ vẫn xanh — vì bộ thử nạp dữ liệu giả thẳng qua `mapTask()`, không bao giờ chạy câu truy
vấn thật. Trên máy thật thì PostgREST không trả về cột đó, `mapTask` đọc ra `undefined`, và
chức năng định kỳ chết lặng: không lỗi, không cảnh báo, chỉ là không bao giờ gợi ý. `J30` đối
chiếu tĩnh giữa `TASK_COLS` và các cột `mapTask()` thật sự đọc — cách duy nhất bắt được nó mà
không cần một Supabase thật.

**`J30` lúc mới viết là một phép thử RỖNG.** Chuỗi JS nằm trong `"""..."""` của Python, nên
`\b` trong regex bị Python đọc thành ký tự backspace. Regex không khớp gì, danh sách thiếu
luôn rỗng, và phép thử luôn PASS kể cả khi app hỏng. Chỉ lộ ra vì có bước thử phá. Nay dùng
`r"""` — và đó là lý do dòng chú thích ngay trên nó tồn tại.

**Bài thứ ba đến từ máy chạy thật, không bộ thử nào bắt được.** Người dùng tạo việc có chu
kỳ và nhận `invalid input syntax for type uuid: "nhap-1797992894625-942"`. Tôi đã cấp mã chuỗi
`recur_group` bằng `newId()` — hàm cố ý sinh mã TẠM cho dòng chưa tồn tại dưới database, không
bao giờ được gửi đi. Còn `recur_group` thì **có** được gửi. Cả 161 phép thử đều xanh vì không
phép nào chạm tới Postgres. `J31` nay đối chiếu tĩnh ngay tại `taskToRow()`: mọi cột kiểu `uuid`
phải nhận đúng dạng `uuid`. Đã dựng lại đúng lỗi cũ để xác nhận nó đỏ.

> Khối J đã **thử phá có chủ đích** 6 lần: bỏ kẹp ngày cuối tháng, bỏ `tenGoc()`, bỏ lọc theo
> PIC, nới ngưỡng `DAN_TRUOC`, bỏ cột khỏi `TASK_COLS`, và lọc `recur` ngay lúc gom nhóm.
> → lần lượt đỏ ở `J6/J7/J8`, `J13/J13b/J14b`, `J19`, `J15/J18`, `J30`, `J21`. Cả sáu đều bị
> bắt. `app.js` phục hồi sau mỗi lần và **đối chiếu sha256 là khớp**.

> Khối I đã **thử phá có chủ đích** 5 lần: bỏ lọc `canEditField`, bỏ lọc theo PIC, đổi
> ngưỡng `sapDenHan`, bỏ điều kiện loại trừ của `qua_han_lau`, cho badge hiện số 0.
> → 7 phép thử đỏ (`I7`, `I11`, `I12`, `I13`, `I15`, `I16`, `I29`). Không lần nào lọt.
> Sau đó `app.js` được phục hồi từ bản sao và **đối chiếu sha256 là khớp**.

### Nó KHÔNG kiểm cái gì

**Không kiểm RLS.** Nó chạy bằng dữ liệu giả nhét thẳng vào bộ nhớ trình duyệt, nên
mọi phép thử quyền trong khối E chỉ nói "giao diện có chặn", không nói "database có
chặn". Cũng không kiểm: đăng nhập thật, đọc/ghi thật về Postgres, trigger, Edge Function.

Bộ thử **tạm ghi đè `config.js`** rồi trả lại nguyên trạng khi xong (kể cả lúc hỏng).
Nếu máy dừng giữa chừng và còn file `config.js.bak-test` thì đổi tên nó về `config.js`.

---

## `test-build.cmd` — bản deploy, không phải bản chạy ở máy

Bộ này tồn tại vì một khe hở cụ thể: `test.cmd` **tự viết `config.js` của riêng nó**
rồi xoá đi khi chạy xong. Nghĩa là cái `config.js` thật sự được deploy — cái do
`build.js` sinh ra từ biến môi trường — chưa hề được trình duyệt nào đọc thử. Hỏng ở
đó thì chỉ lòi ra **sau khi** deploy, tức là người dùng phát hiện trước mình.

Máy chủ thử nghiệm **đọc header thẳng từ `vercel.json`** chứ không tự viết CSP của riêng nó:
một CSP chéo nhau với file thật thì phép thử "CSP không làm vỡ app" chẳng chứng minh được gì.

Nó chạy `build.js` với key giả (đúng hình dạng JWT, `role = anon`, **không gọi mạng** —
`createClient` chỉ dùng chuỗi, không kết nối gì cho tới lệnh truy vấn đầu tiên), rồi
phục vụ `public/` **y nguyên**, không đụng vào `config.js`.

| Khối | Phải ra kết quả gì |
|---|---|
| B0 | Cấu hình sai thì build **thoát mã 1**: thiếu biến, thiếu một trong hai, hoặc key có `role = service_role` |
| B1 | `node build.js` thoát mã 0 |
| B2 | `public/` chỉ có đúng 5 file được phép (`index.html`, `app.js`, `config.js`, 2 ảnh, thư viện), không thừa không thiếu |
| B3 | `public/index.html` và `public/app.js` giống bản gốc **từng byte** |
| B4 | `public/` không lọt `db/`, `test/`, `supabase/`, `.git`, `README.md` |
| B5–B7 | Chromium đọc được `window.TASKBOARD_CONFIG`, `url` và `anonKey` đúng **từng ký tự** |
| B8 | Client Supabase dựng lên được từ chính config đó |
| B9 | Ô đăng nhập mở khoá — không báo "Thiếu cấu hình" |
| B10–B11 | Không file nào 404, Console sạch |
| B12–B14 | Trang **không gọi ra bất kỳ tên miền ngoài nào**; không còn dấu vết `esm.sh`; thư viện nạp được |
| B15–B18 | CSP **thật sự chặn** một script từ tên miền khác, và header CSP có mặt đúng nội dung |
| B19 | sha256 của `vendor/supabase-js.js` khớp con số ghi trong `vendor/README.md` |
| B17 | `script-src` đúng **bằng** `'self'` — không có `'unsafe-inline'` lẫn vào |
| B17b | `style-src` **vẫn còn** `'unsafe-inline'` — chốt lại hạn chế đã biết, chưa gỡ |
| B20–B20b | `index.html` không còn thẻ `<script>` nội tuyến nào, và không có handler `on...=` |

> B17, B20 và B20b canh cho `script-src 'self'` khỏi lặng lẽ bị nới ra. Cả ba đã được **thử
> phá có chủ đích** (chèn lại `<script>` nội tuyến, thêm `onclick=`, nới CSP) và cả ba đều
> hỏng đúng như phải hỏng — nên chúng là phép thử thật, không phải điều kiện luôn đúng.
>
> B20/B20b quét trên bản **đã bỏ chú thích HTML**. Chính chú thích trong `index.html` có nhắc
> tới `<script>` nội tuyến và `onclick="..."` để cảnh báo người sửa file; quét cả chú thích thì
> phép thử báo hỏng vì đọc đúng lời cảnh báo của nó.

Node không nằm trên PATH thì chỉ cho nó đường dẫn:

```
set NODE=C:\duong\dan\node.exe
test-build.cmd
```

Khối B0 là phần quan trọng nhất: một build **"thành công" với cấu hình sai** sẽ deploy
ra trang hỏng, và chỉ người dùng mở lên mới biết. Build đỏ thì nhìn thấy ngay trên Vercel.

---

## `test-rls.cmd` — người lạ cầm anon key thấy được gì

Đây là câu hỏi quan trọng nhất của một repo công khai. anon key nằm trong trình duyệt
của **mọi** người dùng, ai mở F12 cũng chép được. Thứ duy nhất đứng giữa key đó và dữ
liệu của phòng là RLS.

Bộ này gọi **thẳng REST API của Supabase** — không qua trình duyệt, không qua
`index.html` — với đúng một anon key và **không có token đăng nhập nào**:

| Khối | Phải ra kết quả gì |
|---|---|
| A | Không có key → mọi bảng trả `401` |
| B | Có anon key, chưa đăng nhập → **mọi bảng trả về rỗng** |
| C | Đếm bằng `Prefer: count=exact` → vẫn ra 0, không chỉ là bị cắt trang |
| D | Thử `INSERT`/`PATCH` → phải bị từ chối |
| E | `auth.users` không lộ ra qua REST |

Trả về dữ liệu = **lỗ hổng**, không phải "tính năng". Sửa ở `db/schema.sql` mục 6
(POLICY), không phải ở `index.html`.

Bộ này tự dừng nếu `config.js` thiếu key, và **tự dừng nếu key trong đó có `role` khác
`anon`** — đặt `service_role` key vào trình duyệt là giao cả database cho người lạ.

> Vẫn **không thay thế `db/rls-tests.sql`**. Bộ này chỉ kiểm phía ngoài: người chưa
> đăng nhập thì không thấy gì. Nó không kiểm được nhân viên đã đăng nhập có sửa được
> cột khoá không, trigger có đếm đúng `due_changes` không, hạn gốc có bị sửa được
> không. Mấy thứ đó phải chạy trong SQL Editor.
