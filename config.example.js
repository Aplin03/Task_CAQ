/* =========================================================================
   TaskBoard — cấu hình kết nối Supabase        (MẪU — copy thành config.js)
   -------------------------------------------------------------------------
   BẮT BUỘC phải có. App không còn chế độ demo: không có config.js thì màn đăng
   nhập báo "Thiếu cấu hình" và dừng lại, chứ không lặng lẽ chạy bằng dữ liệu giả.

   Cách dùng
     1. Copy file này thành  config.js  (để cạnh index.html).
     2. Điền 2 giá trị dưới, lấy ở Supabase → Project Settings → API.
     3. Mở bằng  start.cmd  (KHÔNG double-click index.html — trình duyệt chặn
        nạp thư viện Supabase từ file://, xem README).

   -------------------------------------------------------------------------
   Vì sao file này không nằm trong repo
   -------------------------------------------------------------------------
   anon key vốn được thiết kế để lộ ra trình duyệt — nó KHÔNG phải mật khẩu.
   Thứ duy nhất đứng giữa người cầm anon key và dữ liệu của phòng là RLS ở
   Postgres. Repo này công khai, nên nguyên tắc đặt ra là: chỉ điền key vào
   đây sau khi db/rls-tests.sql chạy xanh hết 11 khối. Trước đó, key nằm trên
   máy bạn thì còn gỡ được; nằm trong repo công khai thì không.

   TUYỆT ĐỐI không điền service_role key vào file này. Key đó bỏ qua mọi RLS;
   đặt nó vào trình duyệt là giao cả database cho bất kỳ ai mở DevTools.
   ========================================================================= */
window.TASKBOARD_CONFIG = {
  url:     '',   // ví dụ: https://xxxxxxxxxxxxxxxx.supabase.co
  anonKey: ''    // chuỗi dài bắt đầu bằng "eyJ..." — anon / publishable key
};
