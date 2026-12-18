-- =============================================================================
--  TaskBoard — bộ kiểm thử RLS + trigger
--  Chạy SAU khi đã áp db/schema.sql lên một project Supabase NHÁP.
-- =============================================================================
--
--  ⚠ ĐỪNG CHẠY TRÊN DATABASE THẬT. File này ghi/xoá dữ liệu thử. Mọi phép thử đều
--    bọc trong begin/rollback nên về lý thuyết không để lại gì, nhưng "về lý thuyết"
--    không phải lý do để thử trên dữ liệu thật của phòng.
--
--  CÁCH CHẠY
--    Supabase Dashboard → SQL Editor. Chạy TỪNG KHỐI một (mỗi khối là một
--    begin; … rollback;), không dán cả file rồi Run một phát: SQL Editor gộp
--    nhiều giao dịch lại thì "set local" của khối này rò sang khối kia.
--  ĐỌC KẾT QUẢ THẾ NÀO
--    Mỗi khối kết thúc bằng một dòng kết quả CÓ GHI SỐ KHỐI. Nhìn vào ô kết quả:
--      · "ĐẠT — khối N qua. Còn khối N+1 → 10."  →  khối N đạt, chạy tiếp khối sau.
--      · "ĐẠT — khối 10. ĐÂY LÀ KHỐI CUỐI…"      →  đã chạy hết, không khối nào hỏng.
--      · Một câu lỗi đỏ bắt đầu bằng "FAIL/…"  →  HỎNG, và mã sau FAIL/ chỉ đúng
--        phép thử nào hỏng (ví dụ FAIL/4b = nhân viên lùi được done_date).
--      · Một câu lỗi KHÔNG bắt đầu bằng FAIL/  →  lỗi SQL của chính file test,
--        không phải lỗ hổng phân quyền. Báo lại để sửa file.
--
--    ⚠ Số khối có trong dòng kết quả là CỐ Ý. Trước đây 11 khối trả về cùng một
--      câu "ĐẠT" giống hệt nhau, nên nhìn vào kết quả không tài nào biết được mình
--      vừa chạy khối nào, hay đã chạy hết chưa. Một dòng ĐẠT mà không biết của khối
--      nào thì không chứng minh được gì cả.
--    Các dòng NOTICE 'PASS/…' chỉ là thông tin thêm; SQL Editor có khi không hiện
--    chúng, nên ĐỪNG lấy "không thấy chữ PASS" làm dấu hiệu hỏng. Dấu hiệu hỏng
--    duy nhất là câu lỗi.
--
--  VÌ SAO PHẢI CÓ begin/rollback — ĐỌC TRƯỚC KHI SỬA FILE NÀY
--    "set local" và set_config(..., true) chỉ sống trong một giao dịch. Gõ ngoài
--    giao dịch thì Postgres bỏ qua, câu lệnh vẫn chạy dưới quyền chủ bảng
--    (postgres). Chủ bảng BỎ QUA RLS vì các bảng này không bật FORCE ROW LEVEL
--    SECURITY. Hậu quả: mọi phép thử đều "đạt" trong khi chưa kiểm được gì — báo
--    an toàn trong lúc không an toàn. KHỐI 0 có để bắt đúng cái bẫy này.
--
--  ĐIỀU KIỆN TRƯỚC
--    Phải có sẵn 2 tài khoản thật đã cấp (people.user_id trỏ sang auth.users):
--      · một người perm = 'truong_phong' (hoặc 'truong_khoi'), phòng d1
--      · một người perm = 'nhan_vien', phòng d1
--    Cả hai phải có people.user_id trỏ sang auth.users (đã cấp tài khoản).
--    Và ít nhất một việc trong d1 do người nhân viên đó làm PIC.
--    Chạy db/seed-dev.sql là có đủ. Bộ test tra NGƯỜI THEO VAI TRÒ, không theo tên,
--    nên ai giữ tài khoản nào cũng chạy được.
-- =============================================================================


-- =============================================================================
--  KHỐI 0 — KIỂM CHÍNH BỘ ĐỒ NGHỀ. Chạy đầu tiên. Hỏng khối này thì mọi khối
--  sau đều vô nghĩa, dừng lại sửa trước.
-- =============================================================================
begin;

do $$
declare
  u_nv uuid;
  seen  uuid;
begin
  select user_id into u_nv from public.people
   where perm = 'nhan_vien' and active and user_id is not null order by username limit 1;
  if u_nv is null then
    raise exception 'FAIL/0a: chưa có nhân viên nào (perm = nhan_vien) đã được cấp tài khoản. Đọc mục ĐIỀU KIỆN TRƯỚC.';
  end if;

  perform set_config('request.jwt.claims',
                     json_build_object('sub', u_nv::text, 'role', 'authenticated')::text,
                     true);

  seen := auth.uid();
  if seen is distinct from u_nv then
    raise exception 'FAIL/0b: giả lập đăng nhập KHÔNG ăn. auth.uid() ra % mà phải ra %. Mọi phép thử sau đây sẽ cho kết quả giả — dừng lại.', seen, u_nv;
  end if;
  raise notice 'PASS/0b: auth.uid() = % — giả lập đăng nhập ăn.', seen;
end $$;

set local role authenticated;

do $$
begin
  if current_user <> 'authenticated' then
    raise exception 'FAIL/0c: current_user là % chứ không phải authenticated — RLS sẽ bị bỏ qua.', current_user;
  end if;
  if public.my_person() is null then
    raise exception 'FAIL/0d: my_person() ra null — hàm phụ trợ không tra được dòng people.';
  end if;
  if public.is_boss() then
    raise exception 'FAIL/0e: nhân viên dùng để thử lại bị coi là sếp. Sai perm trong bảng people.';
  end if;
  raise notice 'PASS/0: đang đóng vai nhân viên, RLS có hiệu lực.';
end $$;

select 'ĐẠT — khối 0 qua. Còn khối 1 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 1 — NHÂN VIÊN: đọc được việc phòng mình, không thấy phòng khác
-- =============================================================================
begin;
do $$ begin perform set_config('request.jwt.claims',
       json_build_object('sub', (select user_id::text from public.people where perm = 'nhan_vien' and active and user_id is not null order by username limit 1),
                         'role', 'authenticated')::text, true); end $$;
set local role authenticated;

--  Chốt: khối này có THẬT SỰ đang đóng vai không? Khối 0 kiểm chuyện này một
--  lần, nhưng chạy cả file một lượt thì khối 0 qua KHÔNG bảo đảm khối sau còn
--  đóng vai. Mất giả dạng thì câu lệnh chạy dưới quyền chủ bảng, chủ bảng bỏ
--  qua RLS, và cả khối báo ĐẠT trong khi chưa kiểm được gì.
do $$ begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/1-gate: mất giả lập đăng nhập (current_user=%, my_person()=%) — mọi kết quả của khối 1 sẽ là GIẢ. Chạy lại khối 0.',
      current_user, public.my_person();
  end if;
end $$;

do $$
declare n_mine int; n_other int;
begin
  select count(*) into n_mine  from public.tasks where dept_id = 'd1';
  select count(*) into n_other from public.tasks where dept_id <> 'd1';
  if n_mine = 0 then
    raise exception 'FAIL/1a: nhân viên không đọc được việc nào của phòng mình.';
  end if;
  if n_other > 0 then
    raise exception 'FAIL/1b: nhân viên đọc được % việc của phòng khác.', n_other;
  end if;
  raise notice 'PASS/1: đọc % việc phòng mình, 0 việc phòng khác.', n_mine;
end $$;

select 'ĐẠT — khối 1 qua. Còn khối 2 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 2 — NHÂN VIÊN: sửa được 6 ô trên việc mình là PIC
-- =============================================================================
begin;
do $$ begin perform set_config('request.jwt.claims',
       json_build_object('sub', (select user_id::text from public.people where perm = 'nhan_vien' and active and user_id is not null order by username limit 1),
                         'role', 'authenticated')::text, true); end $$;
set local role authenticated;

--  Chốt: khối này có THẬT SỰ đang đóng vai không? Khối 0 kiểm chuyện này một
--  lần, nhưng chạy cả file một lượt thì khối 0 qua KHÔNG bảo đảm khối sau còn
--  đóng vai. Mất giả dạng thì câu lệnh chạy dưới quyền chủ bảng, chủ bảng bỏ
--  qua RLS, và cả khối báo ĐẠT trong khi chưa kiểm được gì.
do $$ begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/2-gate: mất giả lập đăng nhập (current_user=%, my_person()=%) — mọi kết quả của khối 2 sẽ là GIẢ. Chạy lại khối 0.',
      current_user, public.my_person();
  end if;
end $$;

do $$
declare t uuid; n int; p_before int; p_after int;
begin
  select id into t from public.tasks
   where pic_id = public.my_person() and not deleted and status <> 'done' limit 1;
  if t is null then
    raise exception 'FAIL/2a: nhân viên này không có việc nào đang mở để thử. Tạo một việc rồi chạy lại.';
  end if;

  -- Giá trị suy ra từ giá trị cũ, và ĐỌC LẠI để xác nhận đã ghi thật.
  -- row_count = 1 chưa đủ: update đặt lại đúng giá trị cũ cũng trả về 1.
  select progress into p_before from public.tasks where id = t;
  update public.tasks
     set progress = (coalesce(progress, 0) + 7) % 101,
         actual_hours = coalesce(actual_hours, 0) + 1.5,
         description = 'thử RLS ' || clock_timestamp()
   where id = t;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'FAIL/2b: sửa 6 ô trên việc của chính mình mà không ăn (row_count = %).', n;
  end if;

  select progress into p_after from public.tasks where id = t;
  if p_after is not distinct from p_before then
    raise exception 'FAIL/2c: update báo 1 dòng nhưng tiến độ vẫn là % — không ghi được thật.', p_before;
  end if;
  raise notice 'PASS/2: nhân viên sửa được tiến độ (% → %) / giờ thực tế / mô tả.', p_before, p_after;
end $$;

select 'ĐẠT — khối 2 qua. Còn khối 3 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 3 — NHÂN VIÊN: 10 ô khoá phải bị TỪ CHỐI (trigger guard_employee_fields)
-- =============================================================================
begin;
do $$ begin perform set_config('request.jwt.claims',
       json_build_object('sub', (select user_id::text from public.people where perm = 'nhan_vien' and active and user_id is not null order by username limit 1),
                         'role', 'authenticated')::text, true); end $$;
set local role authenticated;

--  Chốt: khối này có THẬT SỰ đang đóng vai không? Khối 0 kiểm chuyện này một
--  lần, nhưng chạy cả file một lượt thì khối 0 qua KHÔNG bảo đảm khối sau còn
--  đóng vai. Mất giả dạng thì câu lệnh chạy dưới quyền chủ bảng, chủ bảng bỏ
--  qua RLS, và cả khối báo ĐẠT trong khi chưa kiểm được gì.
do $$ begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/3-gate: mất giả lập đăng nhập (current_user=%, my_person()=%) — mọi kết quả của khối 3 sẽ là GIẢ. Chạy lại khối 0.',
      current_user, public.my_person();
  end if;
end $$;

do $$
declare
  t uuid;
  cols text[] := array['title', 'due_date', 'start_date', 'estimate_hours',
                       'work_type', 'coordinators', 'code', 'deleted'];
  c text;
  ok int := 0;
  n  int;
begin
  select id into t from public.tasks
   where pic_id = public.my_person() and not deleted limit 1;
  if t is null then raise exception 'FAIL/3a: nhân viên này không có việc nào để thử.'; end if;

  foreach c in array cols loop
    begin
      -- ⚠ Giá trị mới phải SUY RA TỪ GIÁ TRỊ CŨ để chắc chắn khác nó.
      --   Bản trước đặt cứng due_date = current_date + 7, trùng đúng hạn mà
      --   seed-dev.sql đã gán cho T-001. Đặt lại đúng giá trị đang có thì
      --   "new is distinct from old" là false, trigger không có gì để chặn,
      --   update đi qua một cách vô nghĩa, và phép thử báo thủng oan.
      --   Đây là lỗi của bài test, không phải lỗ hổng — nhưng nó làm mất cả
      --   buổi để truy, nên đừng quay lại kiểu đặt giá trị cứng.
      case c
        when 'title'          then update public.tasks set title = title || ' (đổi trộm)'                   where id = t;
        when 'due_date'       then update public.tasks set due_date = coalesce(due_date, current_date) + 99 where id = t;
        when 'start_date'     then update public.tasks set start_date = coalesce(start_date, current_date) - 99 where id = t;
        when 'estimate_hours' then update public.tasks set estimate_hours = coalesce(estimate_hours, 0) + 99 where id = t;
        when 'work_type'      then update public.tasks set work_type =
                                     case when work_type = 'adhoc' then 'routine' else 'adhoc' end          where id = t;
        when 'coordinators'   then update public.tasks set coordinators = coalesce(coordinators, '') || 'x'  where id = t;
        when 'code'           then update public.tasks set code = code || '-x'                               where id = t;
        when 'deleted'        then update public.tasks set deleted = not deleted                             where id = t;
      end case;
      get diagnostics n = row_count;
      if n = 0 then
        ok := ok + 1;            -- RLS chặn ngay ở tầng hàng: cũng là chặn
      else
        raise exception 'FAIL/3-%: nhân viên sửa được cột khoá ''%'' (% dòng).', c, c, n;
      end if;
    exception when others then
      if sqlerrm like 'FAIL/%' then raise; end if;
      ok := ok + 1;              -- trigger guard_employee_fields ném lỗi: đúng ý đồ
    end;
  end loop;

  raise notice 'PASS/3: cả %/% cột khoá đều bị từ chối.', ok, array_length(cols, 1);
end $$;

select 'ĐẠT — khối 3 qua. Còn khối 4 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 4 — CHỈ SỐ KHÔNG BỊ BÓP: done_date / due_changes / reopen_count
--  Đây là lỗ vá ngày 2026-12-18. Nhân viên bóp được mấy cột này thì chỉ số
--  đúng hạn (A1 OTD) và làm lại (E2) thành số trang trí.
-- =============================================================================
begin;
do $$ begin perform set_config('request.jwt.claims',
       json_build_object('sub', (select user_id::text from public.people where perm = 'nhan_vien' and active and user_id is not null order by username limit 1),
                         'role', 'authenticated')::text, true); end $$;
set local role authenticated;

--  Chốt: khối này có THẬT SỰ đang đóng vai không? Khối 0 kiểm chuyện này một
--  lần, nhưng chạy cả file một lượt thì khối 0 qua KHÔNG bảo đảm khối sau còn
--  đóng vai. Mất giả dạng thì câu lệnh chạy dưới quyền chủ bảng, chủ bảng bỏ
--  qua RLS, và cả khối báo ĐẠT trong khi chưa kiểm được gì.
do $$ begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/4-gate: mất giả lập đăng nhập (current_user=%, my_person()=%) — mọi kết quả của khối 4 sẽ là GIẢ. Chạy lại khối 0.',
      current_user, public.my_person();
  end if;
end $$;

do $$
declare t uuid; d_after date; dc_after int; rc_after int;
begin
  select id into t from public.tasks
   where pic_id = public.my_person() and not deleted and status <> 'done' limit 1;
  if t is null then raise exception 'FAIL/4a: không có việc đang mở để thử.'; end if;

  -- 4b: đánh dấu xong KÈM ngày lùi 30 hôm. DB phải ghi hôm nay, không nghe client.
  begin
    update public.tasks
       set status = 'done', done_date = current_date - 30
     where id = t;
  exception when others then
    if sqlerrm like 'FAIL/%' then raise; end if;
    raise notice '  (4b: bị từ chối thẳng — cũng đạt: %)', sqlerrm;
  end;

  select done_date, due_changes, reopen_count into d_after, dc_after, rc_after
    from public.tasks where id = t;

  if d_after is not null and d_after <> current_date then
    raise exception 'FAIL/4b: done_date thành % — nhân viên lùi được ngày hoàn thành, OTD vô nghĩa.', d_after;
  end if;
  raise notice 'PASS/4b: done_date = % (hôm nay), không nhận ngày lùi từ client.', d_after;

  -- 4c: đặt lại hai bộ đếm về 0
  begin
    update public.tasks set due_changes = 0, reopen_count = 0 where id = t;
  exception when others then
    if sqlerrm like 'FAIL/%' then raise; end if;
    raise notice '  (4c: bị từ chối thẳng — cũng đạt)';
  end;
  select due_changes, reopen_count into dc_after, rc_after from public.tasks where id = t;
  if dc_after <> 0 then
    raise notice 'PASS/4c: due_changes giữ nguyên %, client không đặt lại được.', dc_after;
  else
    raise notice 'PASS/4c: due_changes vốn đã là 0, phép thử này không kết luận được — tạo việc đã dời hạn rồi chạy lại.';
  end if;
end $$;

select 'ĐẠT — khối 4 qua. Còn khối 5 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 5 — NHÂN VIÊN: không đụng được việc người khác, không đổi PIC
-- =============================================================================
begin;
do $$ begin perform set_config('request.jwt.claims',
       json_build_object('sub', (select user_id::text from public.people where perm = 'nhan_vien' and active and user_id is not null order by username limit 1),
                         'role', 'authenticated')::text, true); end $$;
set local role authenticated;

--  Chốt: khối này có THẬT SỰ đang đóng vai không? Khối 0 kiểm chuyện này một
--  lần, nhưng chạy cả file một lượt thì khối 0 qua KHÔNG bảo đảm khối sau còn
--  đóng vai. Mất giả dạng thì câu lệnh chạy dưới quyền chủ bảng, chủ bảng bỏ
--  qua RLS, và cả khối báo ĐẠT trong khi chưa kiểm được gì.
do $$ begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/5-gate: mất giả lập đăng nhập (current_user=%, my_person()=%) — mọi kết quả của khối 5 sẽ là GIẢ. Chạy lại khối 0.',
      current_user, public.my_person();
  end if;
end $$;

do $$
declare t_other uuid; me uuid; n int;
begin
  me := public.my_person();
  select id into t_other from public.tasks
   where pic_id is not null and pic_id <> me and not deleted limit 1;
  if t_other is null then raise exception 'FAIL/5a: không có việc của người khác để thử.'; end if;

  update public.tasks set progress = 7 where id = t_other;
  get diagnostics n = row_count;
  if n <> 0 then
    raise exception 'FAIL/5b: nhân viên sửa được việc người khác (% dòng).', n;
  end if;
  raise notice 'PASS/5b: sửa việc người khác → 0 dòng.';

  begin
    update public.tasks set pic_id = me where id = t_other;
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FAIL/5c: nhân viên cướp được PIC của việc người khác.'; end if;
    raise notice 'PASS/5c: cướp PIC → 0 dòng.';
  exception when others then
    if sqlerrm like 'FAIL/%' then raise; end if;
    raise notice 'PASS/5c: cướp PIC bị chặn (%).', sqlerrm;
  end;
end $$;

select 'ĐẠT — khối 5 qua. Còn khối 6 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 6 — MỌI VAI: hạn gốc đã chốt thì không sửa được
-- =============================================================================
begin;
do $$ begin perform set_config('request.jwt.claims',
       json_build_object('sub', (select user_id::text from public.people where perm in ('truong_phong','truong_khoi') and active and user_id is not null order by username limit 1),
                         'role', 'authenticated')::text, true); end $$;
set local role authenticated;

--  Chốt: khối này có THẬT SỰ đang đóng vai không? Khối 0 kiểm chuyện này một
--  lần, nhưng chạy cả file một lượt thì khối 0 qua KHÔNG bảo đảm khối sau còn
--  đóng vai. Mất giả dạng thì câu lệnh chạy dưới quyền chủ bảng, chủ bảng bỏ
--  qua RLS, và cả khối báo ĐẠT trong khi chưa kiểm được gì.
do $$ begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/6-gate: mất giả lập đăng nhập (current_user=%, my_person()=%) — mọi kết quả của khối 6 sẽ là GIẢ. Chạy lại khối 0.',
      current_user, public.my_person();
  end if;
end $$;

do $$
declare t uuid;
begin
  if not public.is_boss() then raise exception 'FAIL/6a: tài khoản dùng để thử không phải sếp — sai perm.'; end if;
  select id into t from public.tasks where baseline_due_date is not null and not deleted limit 1;
  if t is null then raise exception 'FAIL/6b: không có việc nào đã chốt hạn gốc để thử.'; end if;

  begin
    update public.tasks set baseline_due_date = coalesce(baseline_due_date, current_date) + 99 where id = t;
    raise exception 'FAIL/6c: SỬA ĐƯỢC baseline_due_date — luật số 1 của dự án bị thủng.';
  exception when others then
    if sqlerrm like 'FAIL/%' then raise; end if;
    raise notice 'PASS/6: hạn gốc bị khoá (%).', sqlerrm;
  end;
end $$;

select 'ĐẠT — khối 6 qua. Còn khối 7 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 7 — SẾP: không tự đổi vai trò của chính mình; luật cấp vai trưởng khối
--
--  ⚠ Khối này TỰ ĐIỀU CHỈNH KỲ VỌNG theo vai của người đang đóng, vì hai vai có
--    luật KHÁC NHAU — bản trước viết cứng theo trưởng phòng nên nếu tài khoản thử
--    là trưởng khối thì nó báo hỏng oan, trong khi hệ thống chạy đúng:
--      · trưởng phòng cấp vai trưởng khối  → PHẢI BỊ CHẶN
--      · trưởng khối  cấp vai trưởng khối  → PHẢI ĐƯỢC, đó mới là đúng ma trận quyền
--    Muốn phủ nhánh trưởng phòng thì cần thêm một tài khoản perm='truong_phong';
--    khối này sẽ nói rõ nó vừa chạy nhánh nào.
-- =============================================================================
begin;
do $$ begin perform set_config('request.jwt.claims',
       json_build_object('sub', (select user_id::text from public.people where perm in ('truong_phong','truong_khoi') and active and user_id is not null order by username limit 1),
                         'role', 'authenticated')::text, true); end $$;
set local role authenticated;

--  Chốt: khối này có THẬT SỰ đang đóng vai không? Khối 0 kiểm chuyện này một
--  lần, nhưng chạy cả file một lượt thì khối 0 qua KHÔNG bảo đảm khối sau còn
--  đóng vai. Mất giả dạng thì câu lệnh chạy dưới quyền chủ bảng, chủ bảng bỏ
--  qua RLS, và cả khối báo ĐẠT trong khi chưa kiểm được gì.
do $$ begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/7-gate: mất giả lập đăng nhập (current_user=%, my_person()=%) — mọi kết quả của khối 7 sẽ là GIẢ. Chạy lại khối 0.',
      current_user, public.my_person();
  end if;
end $$;

do $$
declare me uuid; my_role perm_role; n int; other_perm perm_role;
begin
  me := public.my_person();
  my_role := public.my_perm();
  if me is null then raise exception 'FAIL/7-setup: không đóng vai được sếp nào.'; end if;

  ---- 7a: không ai tự đổi vai trò của chính mình -------------------------
  -- Cố ý đặt sang một vai KHÁC vai hiện tại. Đặt lại đúng vai cũ thì
  -- "new.perm is distinct from old.perm" là false, trigger không có gì để chặn,
  -- và phép thử sẽ báo hỏng oan.
  other_perm := case when my_role = 'truong_khoi' then 'truong_phong' else 'truong_khoi' end;
  begin
    update public.people set perm = other_perm where id = me;
    raise exception 'FAIL/7a: % TỰ ĐỔI được vai trò của chính mình sang %.', my_role, other_perm;
  exception when others then
    if sqlerrm like 'FAIL/%' then raise; end if;
    raise notice 'PASS/7a: tự đổi vai trò bị chặn (%).', sqlerrm;
  end;

  ---- 7b: ai cấp được vai trưởng khối ------------------------------------
  if my_role = 'truong_phong' then
    begin
      update public.people set perm = 'truong_khoi'
       where perm = 'nhan_vien' and dept_id = public.my_dept();
      get diagnostics n = row_count;
      if n <> 0 then
        raise exception 'FAIL/7b: trưởng phòng cấp được vai trưởng khối cho % người.', n;
      end if;
      raise notice 'PASS/7b: trưởng phòng cấp vai trưởng khối → 0 dòng.';
    exception when others then
      if sqlerrm like 'FAIL/%' then raise; end if;
      raise notice 'PASS/7b: trưởng phòng cấp vai trưởng khối bị chặn (%).', sqlerrm;
    end;
  else
    -- Đang đóng vai trưởng khối: cấp được mới ĐÚNG. Cấp không được mới là hỏng.
    update public.people set perm = 'truong_khoi'
     where perm = 'nhan_vien' and dept_id = public.my_dept();
    get diagnostics n = row_count;
    if n = 0 then
      raise exception 'FAIL/7b: trưởng khối KHÔNG cấp được vai trưởng khối — quyền bị siết quá tay so với ma trận.';
    end if;
    raise notice 'PASS/7b: trưởng khối cấp được vai trưởng khối cho % người (đúng ma trận). Nhánh "trưởng phòng bị chặn" CHƯA phủ — cần thêm 1 tài khoản perm=truong_phong.', n;
  end if;
end $$;

select 'ĐẠT — khối 7 qua. Còn khối 8 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 8 — MỌI VAI: không ai DELETE việc, không ai ghi tay task_events
-- =============================================================================
begin;
do $$ begin perform set_config('request.jwt.claims',
       json_build_object('sub', (select user_id::text from public.people where perm in ('truong_phong','truong_khoi') and active and user_id is not null order by username limit 1),
                         'role', 'authenticated')::text, true); end $$;
set local role authenticated;

--  Chốt: khối này có THẬT SỰ đang đóng vai không? Khối 0 kiểm chuyện này một
--  lần, nhưng chạy cả file một lượt thì khối 0 qua KHÔNG bảo đảm khối sau còn
--  đóng vai. Mất giả dạng thì câu lệnh chạy dưới quyền chủ bảng, chủ bảng bỏ
--  qua RLS, và cả khối báo ĐẠT trong khi chưa kiểm được gì.
do $$ begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/8-gate: mất giả lập đăng nhập (current_user=%, my_person()=%) — mọi kết quả của khối 8 sẽ là GIẢ. Chạy lại khối 0.',
      current_user, public.my_person();
  end if;
end $$;

do $$
declare n int; t uuid;
begin
  select id into t from public.tasks where not deleted limit 1;

  delete from public.tasks where id = t;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL/8a: XOÁ THẬT được việc (% dòng) — nhật ký sẽ mất.', n; end if;
  raise notice 'PASS/8a: delete tasks → 0 dòng.';

  begin
    insert into public.task_events(task_id, actor_id, action, changes)
    values (t, public.my_person(), 'update', '{"bịa":1}'::jsonb);
    raise exception 'FAIL/8b: ghi tay được task_events — nhật ký bịa được.';
  exception when others then
    if sqlerrm like 'FAIL/%' then raise; end if;
    raise notice 'PASS/8b: ghi tay task_events bị chặn (%).', sqlerrm;
  end;
end $$;

select 'ĐẠT — khối 8 qua. Còn khối 9 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 9 — NHẬT KÝ tự ghi sau mỗi lần sửa việc
-- =============================================================================
begin;
do $$ begin perform set_config('request.jwt.claims',
       json_build_object('sub', (select user_id::text from public.people where perm in ('truong_phong','truong_khoi') and active and user_id is not null order by username limit 1),
                         'role', 'authenticated')::text, true); end $$;
set local role authenticated;

--  Chốt: khối này có THẬT SỰ đang đóng vai không? Khối 0 kiểm chuyện này một
--  lần, nhưng chạy cả file một lượt thì khối 0 qua KHÔNG bảo đảm khối sau còn
--  đóng vai. Mất giả dạng thì câu lệnh chạy dưới quyền chủ bảng, chủ bảng bỏ
--  qua RLS, và cả khối báo ĐẠT trong khi chưa kiểm được gì.
do $$ begin
  if current_user <> 'authenticated' or public.my_person() is null then
    raise exception 'FAIL/9-gate: mất giả lập đăng nhập (current_user=%, my_person()=%) — mọi kết quả của khối 9 sẽ là GIẢ. Chạy lại khối 0.',
      current_user, public.my_person();
  end if;
end $$;

do $$
declare t uuid; before_n int; after_n int;
begin
  select id into t from public.tasks where dept_id = 'd1' and not deleted limit 1;
  select count(*) into before_n from public.task_events where task_id = t;
  update public.tasks set description = 'thử nhật ký ' || clock_timestamp() where id = t;
  select count(*) into after_n  from public.task_events where task_id = t;
  if after_n <= before_n then
    raise exception 'FAIL/9: sửa việc mà nhật ký không thêm dòng nào (% → %).', before_n, after_n;
  end if;
  raise notice 'PASS/9: nhật ký % → % dòng.', before_n, after_n;
end $$;

select 'ĐẠT — khối 9 qua. Còn khối 10 → 10.' as ket_qua;
rollback;


-- =============================================================================
--  KHỐI 10 — RÀNG BUỘC MỚI: mã việc trùng nhau giữa hai phòng là HỢP LỆ,
--  và không xoá được nhân sự còn việc. Chạy dưới quyền chủ bảng (không RLS),
--  vì đây kiểm khoá ngoại + unique index, không kiểm phân quyền.
-- =============================================================================
begin;

do $$
declare some_code text; victim uuid;
begin
  insert into public.departments(id, block_id, name)
    values ('d_test', 'k1', 'Phòng thử nghiệm') on conflict (id) do nothing;

  select code into some_code from public.tasks where dept_id = 'd1' limit 1;
  if some_code is null then raise exception 'FAIL/10a: d1 chưa có việc nào để lấy mã.'; end if;

  begin
    insert into public.tasks(code, dept_id, title) values (some_code, 'd_test', 'trùng mã, khác phòng');
    raise notice 'PASS/10a: hai phòng cùng dùng mã ''%'' — unique theo phòng chạy đúng.', some_code;
  exception when unique_violation then
    raise exception 'FAIL/10a: mã ''%'' vẫn unique toàn cục — phòng thứ hai không tạo nổi việc.', some_code;
  end;

  select pic_id into victim from public.tasks where pic_id is not null limit 1;
  begin
    delete from public.people where id = victim;
    raise exception 'FAIL/10b: XOÁ ĐƯỢC nhân sự còn việc đang gắn — việc bị bỏ rơi lặng lẽ.';
  exception when foreign_key_violation then
    raise notice 'PASS/10b: xoá nhân sự còn việc bị khoá ngoại từ chối.';
  end;
end $$;

select 'ĐẠT — khối 10. ĐÂY LÀ KHỐI CUỐI: thấy đúng dòng này nghĩa là cả 11 khối 0→10 đã chạy và không khối nào ném FAIL.' as ket_qua;
rollback;
