# Kiểm thử giao diện

54 phép thử, chạy trên **Chromium thật** qua Playwright. Không cần Supabase: nó nạp
dữ liệu giả **đúng hình dạng PostgREST trả về** vào trang rồi gọi thẳng các hàm thật.

```
test.cmd
```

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

## Nó KHÔNG kiểm cái gì

**Không kiểm RLS.** Nó chạy bằng dữ liệu giả nhét thẳng vào bộ nhớ trình duyệt, nên
mọi phép thử quyền trong khối E chỉ nói "giao diện có chặn", không nói "database có
chặn". Hàng rào thật nằm ở `db/rls-tests.sql` — phải chạy trong SQL Editor của
Supabase, bộ này không thay thế được.

Cũng không kiểm: đăng nhập thật, đọc/ghi thật về Postgres, trigger, Edge Function.
Muốn kiểm mấy thứ đó thì làm theo mục "Cách kiểm thử nhanh" trong README gốc, bằng tay.

## Lưu ý

Bộ thử **tạm ghi đè `config.js`** rồi trả lại nguyên trạng khi xong (kể cả lúc hỏng).
Nếu máy dừng giữa chừng và còn file `config.js.bak-test` thì đổi tên nó về `config.js`.
