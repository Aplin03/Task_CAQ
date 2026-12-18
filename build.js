/* =========================================================================
   Bước build cho Vercel. Node thuần, KHÔNG phụ thuộc gói nào, không package.json.
   -------------------------------------------------------------------------
   Làm đúng hai việc:
     1. Gom vào thư mục public/ đúng những file trình duyệt cần. Repo còn có
        db/*.sql, test/, supabase/, *.cmd — không việc gì phải phục vụ chúng
        qua web, dù repo vốn đã công khai.
     2. Sinh public/config.js từ BIẾN MÔI TRƯỜNG, để anon key không phải nằm
        trong repo. Trên Vercel: Settings → Environment Variables.

   Chạy tay để xem trước bản deploy:
       node build.js  &&  cd public  &&  python -m http.server 8779
   ========================================================================= */
'use strict';

const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'public');

/* Chỉ những file này ra web. Thêm file mới cho giao diện thì nhớ thêm vào đây,
   nếu không bản deploy sẽ thiếu file mà máy anh vẫn chạy ngon — kiểu hỏng chỉ
   lòi ra sau khi deploy. */
const COPY = ['index.html',
              /* Toan bo ma cua app. Tach khoi index.html de CSP khong phai mo
                 'unsafe-inline' cho script-src. Thieu dong nay la ban deploy ra
                 mot trang tinh khong chay gi het. */
              'app.js',
              'logo.png', 'favicon.png',
              /* Thu vien Supabase, ghim cung trong repo thay vi tai tu CDN.
                 Thieu dong nay la ban deploy khong dang nhap duoc, trong khi
                 may minh van chay ngon vi file nam ngay canh index.html. */
              'vendor/supabase-js.js'];

const url = process.env.SUPABASE_URL || '';
const key = process.env.SUPABASE_ANON_KEY || '';

/* Thiếu biến thì DỪNG HẲN, đừng deploy ra một trang báo "Thiếu cấu hình".
   Build đỏ thì nhìn thấy ngay; trang trắng thì phải có người mở mới biết. */
if (!url || !key) {
  console.error('\nBUILD HỎNG: thiếu biến môi trường.');
  console.error('  SUPABASE_URL      = ' + (url ? 'có' : 'THIẾU'));
  console.error('  SUPABASE_ANON_KEY = ' + (key ? 'có' : 'THIẾU'));
  console.error('\nVercel → Settings → Environment Variables, thêm cả hai rồi deploy lại.');
  console.error('Lấy giá trị ở Supabase → Project Settings → API.\n');
  process.exit(1);
}

/* Chặn nhầm lẫn tai hại nhất: dán service_role key vào đây. Key đó bỏ qua sạch
   RLS, mà build này đưa thẳng nó vào trình duyệt của mọi người. */
const parts = key.split('.');
if (parts.length === 3) {
  try {
    const body = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (body.role && body.role !== 'anon') {
      console.error('\nBUILD HỎNG: SUPABASE_ANON_KEY có role = "' + body.role + '", không phải "anon".');
      console.error('service_role key bỏ qua mọi RLS. Tuyệt đối không đưa vào trình duyệt.\n');
      process.exit(1);
    }
  } catch (e) {
    /* Không giải mã được thì thôi — có thể là định dạng key mới của Supabase
       (sb_publishable_...), không phải JWT. Không chặn oan. */
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const f of COPY) {
  const src = path.join(__dirname, f);
  if (!fs.existsSync(src)) {
    console.error('BUILD HỎNG: không thấy ' + f);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(path.join(OUT, f)), { recursive: true });
  fs.copyFileSync(src, path.join(OUT, f));
  console.log('  copy  ' + f);
}

fs.writeFileSync(
  path.join(OUT, 'config.js'),
  '/* Sinh tự động bởi build.js từ biến môi trường. Đừng sửa tay. */\n' +
  'window.TASKBOARD_CONFIG = ' + JSON.stringify({ url: url, anonKey: key }, null, 2) + ';\n',
  'utf8'
);
console.log('  sinh  config.js  (url = ' + url + ')');
console.log('\nXong. Thư mục phục vụ: public/');
