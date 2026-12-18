-- =============================================================================
--  patch-05 — TẠO TÀI KHOẢN XONG MÀ KHÔNG ĐĂNG NHẬP ĐƯỢC
-- =============================================================================
--
--  TẠI SAO TẠO TRONG AUTHENTICATION RỒI VẪN KHÔNG VÀO ĐƯỢC
--    Vì tạo ở đó mới xong MỘT NỬA. Supabase Authentication chỉ sinh một dòng
--    trong `auth.users` — "người này được phép đăng nhập". Nó KHÔNG biết người
--    đó tên gì, thuộc phòng nào, quyền gì; những thứ đó nằm ở `public.people`.
--
--    Hai bảng nối nhau bằng ĐÚNG MỘT cột: people.user_id -> auth.users.id.
--    Thiếu cột đó thì với app, hai thứ là hai người xa lạ. doLogin() tra:
--        select id, active from people where user_id = <id vừa đăng nhập>
--    Không thấy thì đăng xuất lại và báo "chưa được gắn hồ sơ nhân sự".
--    Đây là chặn có chủ đích: my_person() null thì RLS không cho thấy gì, người
--    ta rơi vào app trống trơn mà không hiểu vì sao. Thà nói thẳng.
--
--  BA TÌNH HUỐNG KHÁC NHAU — CHẠY KHỐI 1 ĐỂ BIẾT MÌNH ĐANG Ở ĐÂU
--
--    (a) Có dòng people rồi, nhưng user_id còn trống   → KHỐI 2 (nối)
--    (b) Chưa có dòng people nào                       → KHỐI 3 (tạo mới)
--    (c) Đăng nhập báo "Email hoặc mật khẩu không đúng" → KHỐI 4 (xác nhận email)
--
--    Về (c): lúc tạo người dùng trong Dashboard có ô "Auto Confirm User"; quên
--    tick thì email_confirmed_at để null và Supabase từ chối ngay, chưa kịp tới
--    bước tra people. App KHÔNG THỂ nói rõ hơn, vì Supabase cố tình trả cùng
--    một lỗi cho "không có tài khoản", "sai mật khẩu" và "chưa xác nhận email"
--    — để không ai dò ra email nào có thật. Đó là chủ ý, đừng sửa app cho nó
--    "rõ hơn": rõ hơn ở đây nghĩa là hở hơn.
--
--  CÁCH CHẠY
--    Supabase Dashboard → SQL Editor. Chạy KHỐI 1 trước, rồi bôi đen đúng khối
--    cần dùng và Run. Mọi khối chạy lại nhiều lần được.
--
--  TẠI SAO PHẢI LÀM BẰNG SQL
--    Vì Edge Function `admin-create-user` — thứ đáng ra làm cả hai nửa trong
--    một lần bấm từ màn Cài đặt — ĐÃ VIẾT NHƯNG CHƯA TRIỂN KHAI. Chừng nào
--    chưa deploy nó thì câu "Nhờ trưởng phòng tạo lại ở màn Cài đặt" mà app
--    hiện ra là chưa làm được, và file này là đường duy nhất.
-- =============================================================================


-- =============================================================================
--  KHỐI 1 — CHỈ ĐỌC. Chạy cả hai câu, không sửa gì cả.
-- =============================================================================

--  1a. Từng tài khoản đăng nhập đang đứng ở đâu
select
  u.email,
  case when u.email_confirmed_at is null
       then 'CHUA XAC NHAN EMAIL_TK -> KHOI 4'
       else 'da xac nhan' end                       as trang_thai_email,
  case when p.id is null
       then 'CHUA NOI HO SO -> KHOI 2 hoac 3'
       else 'da noi: ' || p.full_name end           as trang_thai_ho_so,
  case when p.id is not null and p.active = false
       then 'HO SO BI KHOA (active = false)' end    as ghi_chu,
  u.id                                              as user_id_can_noi
from auth.users u
left join public.people p on p.user_id = u.id
order by u.created_at;

--  1b. Hồ sơ nhân sự chưa nối tài khoản nào — ĐÂY LÀ DANH SÁCH ĐỂ CHỌN Ở KHỐI 2.
--      Chép lấy cột `id` của đúng người cần nối.
select
  p.id            as people_id_chep_cho_khoi_2,
  p.full_name,
  p.username,
  p.email         as email_dang_luu_trong_ho_so,
  p.perm,
  p.dept_id,
  p.active,
  (select count(*) from public.tasks t
    where t.pic_id = p.id and t.deleted = false)  as so_viec_dang_gan
from public.people p
where p.user_id is null
order by p.full_name;

--  Nếu 1b ra dòng của người bạn vừa thêm -> KHỐI 2, và nhớ nhìn cột
--  so_viec_dang_gan: đó là lý do phải NỐI chứ không được tạo dòng mới.
--  Tạo mới là bỏ lại toàn bộ việc đã gán ở hồ sơ cũ.


-- =============================================================================
--  KHỐI 2 — NỐI hồ sơ CÓ SẴN vào tài khoản đăng nhập.
--           Khối này CHỈ update. Nó không bao giờ tạo dòng people mới.
--           Điền 2 dòng rồi bôi đen từ `begin;` tới `commit;` và Run.
-- =============================================================================

begin;

do $$
declare
  ---------------------------------------------------------------------------
  --  Tên biến phải là EMAIL_TK chứ KHÔNG được đặt là EMAIL. Trong PL/pgSQL tên
  --  biến không phân biệt hoa thường, nên biến EMAIL và cột `email` là cùng một
  --  định danh; câu `where lower(email) = lower(EMAIL)` thành mơ hồ và Postgres
  --  dừng thẳng với "column reference email is ambiguous" (mặc định
  --  plpgsql.variable_conflict = error). Đừng đổi lại cho "gọn".
  EMAIL_TK      constant text := 'ho.ten@cong-ty.vn';  -- email đã tạo bên Authentication
  PEOPLE_ID  constant uuid := '00000000-0000-0000-0000-000000000000';
                             -- chép từ cột people_id_chep_cho_khoi_2 ở KHỐI 1b
  ---------------------------------------------------------------------------

  uid        uuid;
  ho_so      public.people%rowtype;
  dung_cho   uuid;
  so_dong    int;
begin
  --  Nói rõ THIẾU DÒNG NÀO. Báo chung chung "chưa điền cấu hình" thì người ta
  --  phải tự dò xem mình sót cái gì — mà lúc đó họ đã điền một dòng rồi.
  if EMAIL_TK = 'ho.ten@cong-ty.vn' then
    raise exception 'CHUA DIEN dòng EMAIL_TK (dòng đầu trong khối declare). Thay ho.ten@cong-ty.vn bằng email thật đã tạo bên Authentication.';
  end if;
  if PEOPLE_ID = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'CHUA DIEN dòng PEOPLE_ID. Chạy câu 1b ở KHỐI 1 trước, chép cột people_id_chep_cho_khoi_2 của đúng người cần nối, dán vào đây.';
  end if;

  --  lower() vì app hạ chữ thường trước khi gửi email đi đăng nhập.
  select id into uid from auth.users where lower(email) = lower(EMAIL_TK);
  if uid is null then
    raise exception 'KHONG THAY tài khoản % trong auth.users. Tạo ở Authentication -> Users trước đã.', EMAIL_TK;
  end if;

  select * into ho_so from public.people where id = PEOPLE_ID;
  if ho_so.id is null then
    raise exception 'KHONG THAY hồ sơ people id=%. Chép lại từ KHỐI 1b.', PEOPLE_ID;
  end if;

  --  Đã nối rồi thì dừng. Ghi đè user_id của một hồ sơ đang dùng nghĩa là
  --  cướp hồ sơ của người khác — kèm toàn bộ việc đã gán cho họ.
  if ho_so.user_id is not null then
    if ho_so.user_id = uid then
      raise notice 'KHONG LAM GI: % đã nối sẵn vào hồ sơ này rồi.', EMAIL_TK;
      raise notice 'Vẫn không vào được thì nguyên nhân nằm chỗ khác — chạy lại KHỐI 1.';
      return;
    end if;
    raise exception 'NGUNG: hồ sơ "%" đang thuộc về một tài khoản KHÁC. Nối đè là cướp hồ sơ của người ta.', ho_so.full_name;
  end if;

  --  user_id là unique: một tài khoản không được giữ hai hồ sơ.
  select id into dung_cho from public.people where user_id = uid;
  if dung_cho is not null then
    raise exception 'NGUNG: tài khoản % đã nối vào hồ sơ khác (people.id = %). Gỡ cái đó trước.', EMAIL_TK, dung_cho;
  end if;

  --  email cũng là unique trên people. Hồ sơ khác đang giữ email này thì dừng,
  --  đừng để Postgres ném lỗi ràng buộc thô cho người dùng đọc.
  select id into dung_cho from public.people
   where lower(email) = lower(EMAIL_TK) and id <> PEOPLE_ID;
  if dung_cho is not null then
    raise exception 'NGUNG: email % đang nằm ở hồ sơ khác (people.id = %). Dữ liệu trùng, xử tay đã.', EMAIL_TK, dung_cho;
  end if;

  update public.people
     set user_id = uid,
         email   = lower(EMAIL_TK)   -- giữ bản sao cho màn Cài đặt; nguồn thật vẫn là auth.users
   where id = PEOPLE_ID;
  get diagnostics so_dong = row_count;

  if so_dong <> 1 then
    raise exception 'NGUNG: sửa % dòng thay vì đúng 1. Không ghi gì cả.', so_dong;
  end if;

  if ho_so.active = false then
    raise notice 'CANH BAO: hồ sơ này đang active = false nên vẫn bị chặn ở bước sau.';
    raise notice 'Mở khoá bằng: update public.people set active = true where id = %;', PEOPLE_ID;
  end if;

  raise notice 'DA NOI % vào hồ sơ "%". Mọi việc đã gán vẫn giữ nguyên.', EMAIL_TK, ho_so.full_name;
  raise notice 'Bảo người đó đăng nhập lại.';
end $$;

commit;

--  Soi lại cho chắc — phải ra đúng 1 dòng, active = true:
--  select p.full_name, p.perm, p.dept_id, p.active, u.email
--    from public.people p join auth.users u on u.id = p.user_id
--   where lower(u.email) = lower('ho.ten@cong-ty.vn');


-- =============================================================================
--  KHỐI 3 — TẠO hồ sơ MỚI, chỉ khi KHỐI 1b không có dòng nào của người này.
--           Nếu 1b có mà bạn vẫn chạy khối này thì sẽ thành hai hồ sơ một người,
--           và hồ sơ cũ giữ hết việc đã gán. Đọc 1b trước.
-- =============================================================================

-- begin;
--
-- do $$
-- declare
--   EMAIL_TK      constant text := 'ho.ten@cong-ty.vn';
--   HO_TEN     constant text := 'Nguyễn Văn A';
--   TEN_NGAN   constant text := 'nguyen.van.a';   -- chỉ a-z 0-9 _ . — KHÔNG dấu, KHÔNG khoảng trắng
--   CHUC_DANH  constant text := 'Chuyên viên';
--   QUYEN      constant text := 'nhan_vien';      -- nhan_vien | truong_phong | truong_khoi
--   PHONG      constant text := 'd1';
--   uid uuid;
-- begin
--   if EMAIL_TK = 'ho.ten@cong-ty.vn' then
--     raise exception 'CHUA DIEN CAU HINH.';
--   end if;
--
--   select id into uid from auth.users where lower(email) = lower(EMAIL_TK);
--   if uid is null then
--     raise exception 'KHONG THAY tài khoản % trong auth.users.', EMAIL_TK;
--   end if;
--
--   if exists (select 1 from public.people where user_id is null
--               and (lower(email) = lower(EMAIL_TK) or lower(username) = lower(TEN_NGAN))) then
--     raise exception 'NGUNG: đã có hồ sơ chưa nối khớp người này. Dùng KHỐI 2 để nối, đừng tạo mới.';
--   end if;
--
--   insert into public.people (user_id, dept_id, username, email, full_name, job_title, perm)
--   values (uid, PHONG, lower(TEN_NGAN), lower(EMAIL_TK), HO_TEN, CHUC_DANH, QUYEN::perm_role);
--   raise notice 'DA TAO hồ sơ nhân sự mới cho %.', EMAIL_TK;
-- end $$;
--
-- commit;


-- =============================================================================
--  KHỐI 4 — XÁC NHẬN EMAIL_TK hộ, khi lúc tạo quên tick "Auto Confirm User".
--
--  ĐỌC KỸ TRƯỚC KHI CHẠY
--    Khối này tự tay đánh dấu "email này đã được xác nhận" mà KHÔNG gửi thư cho
--    ai. Tức bạn đang thay mặt hệ thống khẳng định hộp thư đó có thật và đúng là
--    của người kia. Chỉ làm khi chính bạn vừa tạo tài khoản bằng email công ty
--    mà bạn biết chắc. Đừng dùng cho email người lạ gửi tới.
--
--    Cách sạch hơn, không đụng vào auth: Dashboard -> Authentication -> Users ->
--    bấm vào người đó -> "Send confirmation email"; hoặc xoá đi tạo lại và nhớ
--    tick Auto Confirm User. Chỉ dùng SQL khi thư không tới được.
-- =============================================================================

-- begin;
--
-- do $$
-- declare
--   EMAIL_TK constant text := 'ho.ten@cong-ty.vn';
--   so_dong int;
-- begin
--   if EMAIL_TK = 'ho.ten@cong-ty.vn' then
--     raise exception 'CHUA DIEN CAU HINH.';
--   end if;
--
--   update auth.users
--      set email_confirmed_at = coalesce(email_confirmed_at, now())
--    where lower(email) = lower(EMAIL_TK);
--   get diagnostics so_dong = row_count;
--
--   if so_dong = 0 then
--     raise exception 'KHONG THAY tài khoản % trong auth.users.', EMAIL_TK;
--   end if;
--   raise notice 'DA XAC NHAN email cho %. Thử đăng nhập lại.', EMAIL_TK;
-- end $$;
--
-- commit;
