# vendor/ — thư viện bên ngoài, để thẳng trong repo

## `supabase-js.js`

| | |
|---|---|
| Gói | `@supabase/supabase-js` |
| Phiên bản | **2.120.1** (ghim cứng, không phải dải `@2`) |
| Giấy phép | MIT |
| Nguồn | `dist/umd/supabase.js` trong tarball npm chính chủ |
| Tarball | https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-2.120.1.tgz |
| sha512 tarball (npm công bố) | `sha512-l1a9R/CWyEzjoxhEiYOr80RnX2znPHOZBJetxDjOV/CqJx+O0KPLXY9plsahFL7rs0OgNYQB4gOfijDAL7x9QQ==` |
| sha256 file này | `cd6b2c20154d569a06b18f3e73493db0e2d59b2ae44dd8317a046a8613ca5246` |
| Lấy ngày | 18/12/2026 |

File **giống từng byte** với file trong tarball — không sửa, không nén lại, không
thêm dòng chú thích nào. Thêm một ký tự là hash hết khớp và không ai đối chiếu
được nữa. Mọi thông tin về nó nằm ở file này.

## Vì sao không nạp từ CDN

Trước đây `index.html` làm thế này:

```js
await import('https://esm.sh/@supabase/supabase-js@2');
```

Ba vấn đề cộng lại:

1. **`@2` là một dải, không phải một bản.** Hôm nay và tuần sau có thể là hai
   file khác nhau, không ai hay.
2. **Không có SRI, không có CSP.** Trình duyệt nhận gì từ esm.sh thì chạy nấy.
3. **Đoạn mã đó chạy trên chính trang có ô mật khẩu.** esm.sh bị chiếm hoặc trả
   về mã khác thì mật khẩu nhân viên gõ vào có thể bị lấy — và RLS không cứu
   được, vì kẻ tấn công sẽ có đúng token đăng nhập thật.

Thêm nữa: esm.sh sập là app chết, không ai vào được.

Nay thư viện nằm cùng tên miền với trang, và CSP trong `vercel.json` cấm hẳn
script từ nơi khác. Đổi lại: nâng cấp thư viện là một commit có chủ đích chứ
không còn tự động.

## Cách nâng cấp

```
curl -sS https://registry.npmjs.org/@supabase/supabase-js | <đọc dist-tags.latest>
curl -sS -o pkg.tgz https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-<bản>.tgz
# đối chiếu sha512 của pkg.tgz với dist.integrity npm công bố — KHÁC thì dừng lại
tar -xzf pkg.tgz && cp package/dist/umd/supabase.js vendor/supabase-js.js
```

Rồi cập nhật bảng trên (phiên bản + cả hai hash) và chạy `test-build.cmd`.
Khối B12 so sha256 của file với con số ghi trong chính file README này, nên quên
cập nhật là test đỏ ngay.
