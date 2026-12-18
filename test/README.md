# Kiểm thử

Hai bộ, kiểm hai thứ khác hẳn nhau. Cả hai đều **không thay thế** `db/rls-tests.sql`.

| Lệnh | Kiểm cái gì | Cần gì |
|---|---|---|
| `test.cmd` | Giao diện + ánh xạ dữ liệu, trên Chromium thật | không cần gì |
| `test-rls.cmd` | **Người lạ cầm anon key thì thấy được gì** | `config.js` có `url` + `anonKey` |

---

## `test.cmd` — giao diện

54 phép thử, chạy trên **Chromium thật** qua Playwright. Không cần Supabase: nó nạp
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

### Nó KHÔNG kiểm cái gì

**Không kiểm RLS.** Nó chạy bằng dữ liệu giả nhét thẳng vào bộ nhớ trình duyệt, nên
mọi phép thử quyền trong khối E chỉ nói "giao diện có chặn", không nói "database có
chặn". Cũng không kiểm: đăng nhập thật, đọc/ghi thật về Postgres, trigger, Edge Function.

Bộ thử **tạm ghi đè `config.js`** rồi trả lại nguyên trạng khi xong (kể cả lúc hỏng).
Nếu máy dừng giữa chừng và còn file `config.js.bak-test` thì đổi tên nó về `config.js`.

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
