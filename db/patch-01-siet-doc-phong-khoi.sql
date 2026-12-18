-- =============================================================================
--  BẢN VÁ 01 — siết quyền đọc bảng blocks / departments
--  Áp SAU db/schema.sql. Chạy lại nhiều lần được, không hỏng gì.
-- =============================================================================
--
--  VÌ SAO CÓ BẢN VÁ NÀY
--    Phát hiện ngày 18/12/2026, bằng cách hỏi GET /auth/v1/settings của chính dự án:
--
--        "disable_signup": false
--
--    Tức là TỰ ĐĂNG KÝ ĐANG MỞ. anon key nằm trong trình duyệt của mọi người dùng
--    và repo này công khai, nên bất kỳ ai cũng gọi được /auth/v1/signup và tạo một
--    dòng trong auth.users của dự án.
--
--    Người lạ tự đăng ký như vậy KHÔNG đọc được việc, nhân sự hay nội dung kế
--    hoạch: mấy policy đó đều qua in_my_scope(), mà in_my_scope() coalesce về false
--    khi không có dòng people nào khớp. Chỗ thủng nằm ở hai bảng này:
--
--        create policy blocks_read      ... for select to authenticated using (true);
--        create policy departments_read ... for select to authenticated using (true);
--
--    "using (true)" nghĩa là HỄ ĐĂNG NHẬP ĐƯỢC là đọc được sạch danh sách khối và
--    phòng ban của công ty — kể cả người vừa tự đăng ký xong, chưa ai cấp hồ sơ
--    nhân sự. Tên phòng ban không phải bí mật lớn, nhưng nó cũng chẳng việc gì phải
--    phát cho người lạ, và "using (true)" là loại policy dễ bị sao chép sang bảng
--    khác nhạy cảm hơn.
--
--  ⚠ BẢN VÁ NÀY KHÔNG PHẢI CÁCH SỬA CHÍNH
--    Cách sửa chính là TẮT TỰ ĐĂNG KÝ, và chỉ làm được trên Dashboard:
--      Authentication → Sign In / Providers → Email → tắt "Allow new users to sign up"
--    Tắt xong thì chạy test-rls.cmd, khối F phải chuyển sang PASS.
--    Bản vá này là lớp thứ hai: để một tài khoản lỡ tạo rồi, hoặc tự đăng ký lỡ bị
--    bật lại, vẫn không đọc nổi gì. Hai thứ làm cả hai, đừng chọn một.
--
--  ẢNH HƯỞNG TỚI APP
--    index.html đọc blocks + departments ngay sau khi đăng nhập, để lấy tên phòng
--    và tên khối hiển thị. Sau bản vá:
--      · nhân viên / trưởng phòng → thấy đúng phòng mình và khối chứa phòng đó
--      · trưởng khối              → thấy mọi phòng, mọi khối (in_my_scope luôn true)
--      · người không có dòng people → thấy 0 dòng, và app đã có sẵn câu báo
--        "chưa được gắn hồ sơ nhân sự" rồi đăng xuất
--    Không màn hình nào cần danh sách phòng ban ngoài phạm vi của mình.
-- =============================================================================


-- -----------------------------------------------------------------------------
--  1. Hàm phụ trợ: khối của người đang đăng nhập
-- -----------------------------------------------------------------------------
--  security definer: hàm này tự đọc people/departments bỏ qua RLS. Bắt buộc phải
--  vậy, nếu không thì policy gọi nó lại đi qua RLS của chính bảng đang xét và sinh
--  đệ quy. search_path khoá cứng để không ai chèn được bảng giả vào trước public.
create or replace function public.my_block()
returns text language sql stable security definer set search_path = public as $$
  select d.block_id
    from public.people p
    join public.departments d on d.id = p.dept_id
   where p.user_id = auth.uid() and p.active
   limit 1;
$$;

revoke all on function public.my_block() from public;
grant execute on function public.my_block() to authenticated, service_role;


-- -----------------------------------------------------------------------------
--  2. departments: chỉ thấy phòng trong phạm vi của mình
-- -----------------------------------------------------------------------------
drop policy if exists departments_read on public.departments;
create policy departments_read on public.departments
  for select to authenticated
  using (public.in_my_scope(id));


-- -----------------------------------------------------------------------------
--  3. blocks: chỉ thấy khối chứa phòng của mình (trưởng khối thấy hết)
-- -----------------------------------------------------------------------------
drop policy if exists blocks_read on public.blocks;
create policy blocks_read on public.blocks
  for select to authenticated
  using (public.my_perm() = 'truong_khoi' or id = public.my_block());


-- -----------------------------------------------------------------------------
--  4. Kiểm ngay tại chỗ
-- -----------------------------------------------------------------------------
--  Giả lập một người ĐÃ đăng nhập nhưng KHÔNG có dòng people nào — đúng tình
--  huống của người vừa tự đăng ký. Người đó phải đọc ra 0 phòng, 0 khối.
begin;

do $$ begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-8000-000000000000',
                      'role', 'authenticated')::text, true);
end $$;
set local role authenticated;

do $$
declare n_dept int; n_block int;
begin
  if public.my_person() is not null then
    raise exception 'FAIL/patch01-gate: uuid bịa lại tra ra người thật — phép thử này vô nghĩa.';
  end if;
  select count(*) into n_dept  from public.departments;
  select count(*) into n_block from public.blocks;
  if n_dept > 0 then
    raise exception 'FAIL/patch01a: người không có hồ sơ nhân sự vẫn đọc được % phòng ban.', n_dept;
  end if;
  if n_block > 0 then
    raise exception 'FAIL/patch01b: người không có hồ sơ nhân sự vẫn đọc được % khối.', n_block;
  end if;
  raise notice 'PASS/patch01: người lạ đã đăng nhập đọc ra 0 phòng, 0 khối.';
end $$;

select 'ĐẠT — bản vá 01: người đăng nhập mà không có hồ sơ nhân sự không đọc được phòng/khối nào.' as ket_qua;
rollback;


-- -----------------------------------------------------------------------------
--  5. Kiểm người thật vẫn đọc được phòng của mình
-- -----------------------------------------------------------------------------
--  Siết quá tay thì app trống trơn mà không ai biết. Khối này bắt đúng chuyện đó.
begin;

do $$
declare u uuid;
begin
  select user_id into u from public.people
   where active and user_id is not null order by username limit 1;
  if u is null then
    raise exception 'FAIL/patch01c: không có tài khoản nào đã cấp để thử. Chạy db/seed-dev.sql trước.';
  end if;
  perform set_config('request.jwt.claims',
    json_build_object('sub', u::text, 'role', 'authenticated')::text, true);
end $$;
set local role authenticated;

do $$
declare n_dept int; n_block int; my_d text;
begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/patch01-gate2: mất giả lập đăng nhập (current_user=%) — kết quả sẽ là GIẢ.', current_user;
  end if;
  my_d := public.my_dept();
  select count(*) into n_dept  from public.departments where id = my_d;
  select count(*) into n_block from public.blocks;
  if n_dept <> 1 then
    raise exception 'FAIL/patch01d: người thật KHÔNG đọc được phòng của chính mình (%). Siết quá tay.', my_d;
  end if;
  if n_block = 0 then
    raise exception 'FAIL/patch01e: người thật không đọc được khối nào — tên khối sẽ trống trên giao diện.';
  end if;
  raise notice 'PASS/patch01: người thật đọc được phòng % và % khối.', my_d, n_block;
end $$;

select 'ĐẠT — bản vá 01: người thật vẫn đọc được phòng và khối của mình. Áp xong.' as ket_qua;
rollback;
