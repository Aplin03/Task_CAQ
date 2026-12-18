-- =============================================================================
--  TaskBoard — kiểm lược đồ + dữ liệu nền cho project NHÁP
--  Chạy SAU db/schema.sql, TRƯỚC db/rls-tests.sql.
-- =============================================================================
--
--  ⚠ CHỈ CHẠY TRÊN PROJECT NHÁP. File này ghi dữ liệu giả vào bảng thật.
--
--  ĐIỀU KIỆN TRƯỚC — làm trên Dashboard, không làm bằng SQL được:
--    Authentication → Users → "Add user" hai lần:
--      · hung@taskboard.local   ✓ Auto Confirm User
--      · mai@taskboard.local    ✓ Auto Confirm User
--    Mật khẩu đặt thật, ĐỪNG dùng 111. Không cần nhớ UUID: script tự tra
--    auth.users theo email, nên không phải dán tay như mục 8 của schema.sql.
--
--  CÁCH CHẠY: SQL Editor → dán trọn file → Run (một lượt, không chia khối).
--  Đọc phần NOTICE ở output để biết nó làm được tới đâu.
-- =============================================================================


-- =============================================================================
--  A. LƯỢC ĐỒ ĐÃ ÁP ĐỦ CHƯA
--     "Success. No rows returned" chỉ nói câu lệnh cuối không trả dòng nào —
--     không nói là đủ 6 bảng, 4 trigger và đủ policy. Kiểm cho chắc.
-- =============================================================================
do $$
declare
  missing text[] := '{}';
  t text;
  n int;
begin
  -- bảng
  foreach t in array array['blocks','departments','people','objectives','tasks','task_events'] loop
    if to_regclass('public.' || t) is null then missing := missing || ('bảng ' || t); end if;
  end loop;

  -- hàm phụ trợ
  foreach t in array array['my_person','my_perm','my_dept','is_boss','in_my_scope',
                           'tasks_apply_rules','log_task_event',
                           'guard_people_changes','guard_employee_fields'] loop
    if not exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
                    where ns.nspname = 'public' and p.proname = t) then
      missing := missing || ('hàm ' || t);
    end if;
  end loop;

  -- trigger
  foreach t in array array['tasks_apply_rules','tasks_log_event','tasks_guard_employee','people_guard'] loop
    if not exists (select 1 from pg_trigger where tgname = t and not tgisinternal) then
      missing := missing || ('trigger ' || t);
    end if;
  end loop;

  -- hàm cũ phải đã bị gỡ
  if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
              where ns.nspname = 'public' and p.proname = 'lock_baseline_due') then
    missing := missing || 'hàm cũ lock_baseline_due vẫn còn (áp nhầm bản cũ?)';
  end if;

  if array_length(missing, 1) is not null then
    raise exception 'LƯỢC ĐỒ THIẾU: %. Áp lại db/schema.sql.', array_to_string(missing, ' · ');
  end if;

  -- RLS phải BẬT trên cả 6 bảng
  select count(*) into n from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
   where ns.nspname = 'public'
     and c.relname in ('blocks','departments','people','objectives','tasks','task_events')
     and c.relrowsecurity;
  if n <> 6 then
    raise exception 'RLS mới bật trên %/6 bảng — dữ liệu đang hở.', n;
  end if;

  select count(*) into n from pg_policies where schemaname = 'public';
  raise notice 'A/ĐẠT: 6 bảng · 9 hàm · 4 trigger · RLS bật đủ 6/6 · % policy.', n;

  -- unique theo phòng, không phải toàn cục
  if exists (select 1 from pg_constraint where conname = 'tasks_code_key') then
    raise exception 'A/HỎNG: tasks_code_key vẫn còn — mã việc đang unique toàn cục.';
  end if;
  if to_regclass('public.tasks_code_dept_uidx') is null then
    raise exception 'A/HỎNG: thiếu tasks_code_dept_uidx — mã việc chưa unique theo phòng.';
  end if;
  raise notice 'A/ĐẠT: mã việc unique theo (phòng, mã).';
end $$;


-- =============================================================================
--  B. HAI TÀI KHOẢN AUTH ĐÃ TẠO CHƯA
-- =============================================================================
do $$
declare u_hung uuid; u_mai uuid;
begin
  select id into u_hung from auth.users where email = 'hung@taskboard.local';
  select id into u_mai  from auth.users where email = 'mai@taskboard.local';
  if u_hung is null or u_mai is null then
    raise exception
      'THIẾU TÀI KHOẢN AUTH (hung: % · mai: %). Vào Authentication → Users → Add user, nhớ tick Auto Confirm User, rồi chạy lại file này.',
      coalesce(u_hung::text, 'chưa có'), coalesce(u_mai::text, 'chưa có');
  end if;
  raise notice 'B/ĐẠT: đã có 2 tài khoản auth.';
end $$;


-- =============================================================================
--  C. NHÂN SỰ — nối people sang auth.users theo email, không dán UUID tay
-- =============================================================================
insert into public.people (user_id, dept_id, username, full_name, job_title, perm, team, wip_limit, weekly_cap)
select u.id, 'd1', 'hung', 'Nguyễn Văn Hùng', 'Trưởng phòng', 'truong_phong', 'Kế hoạch', 4, 20
  from auth.users u where u.email = 'hung@taskboard.local'
on conflict (username) do nothing;

insert into public.people (user_id, dept_id, username, full_name, job_title, perm, team, wip_limit, weekly_cap)
select u.id, 'd1', 'mai', 'Trần Thị Mai', 'Chuyên viên kế hoạch', 'nhan_vien', 'Kế hoạch', 3, 32
  from auth.users u where u.email = 'mai@taskboard.local'
on conflict (username) do nothing;


-- =============================================================================
--  D. NỘI DUNG KẾ HOẠCH + VIỆC
--     Cố ý dựng đủ các tình huống mà rls-tests.sql cần:
--       · việc của mai đang mở   (khối 2, 3, 4)
--       · việc của hung          (khối 5 — "việc người khác")
--       · việc đã xong           (thử mở lại)
--       · việc đã dời hạn        (khối 4c mới kết luận được)
-- =============================================================================
insert into public.objectives (dept_id, name, fiscal_year, owner_id)
select 'd1', 'Hoàn tất kế hoạch canh tác 2027', '2026', p.id
  from public.people p where p.username = 'hung'
  and not exists (select 1 from public.objectives where name = 'Hoàn tất kế hoạch canh tác 2027');

insert into public.tasks (code, dept_id, title, status, pic_id, objective_id, work_type,
                          is_important, is_urgent, start_date, due_date, progress, estimate_hours)
select v.code, 'd1', v.title, v.status::task_status,
       (select id from public.people where username = v.who),
       (select id from public.objectives where name = 'Hoàn tất kế hoạch canh tác 2027'),
       v.wtype::work_type, v.imp, v.urg,
       current_date - v.d_start, current_date + v.d_due, v.prog, v.est
from (values
  ('T-001', 'Lập dự toán vật tư quý I nông trường Thành Long', 'in_progress', 'mai',  'strategic', true,  true,  20,  7,  40, 24.0),
  ('T-002', 'Rà soát đơn giá phân bón với P. Cung ứng',          'todo',        'mai',  'routine',   true,  false, 10, 14,   0, 16.0),
  ('T-003', 'Tổng hợp sản lượng thu hoạch tháng 11',             'done',        'mai',  'routine',   false, false, 40, -5, 100,  8.0),
  ('T-004', 'Duyệt kế hoạch tưới mùa khô',                       'review',      'hung', 'strategic', true,  true,  15, 10,  70, 12.0),
  ('T-005', 'Cập nhật bản đồ lô thửa sau đo đạc',                'blocked',     'hung', 'support',   false, false, 30, 21,  30, 20.0),
  ('T-006', 'Báo cáo tiến độ gửi Khối Nông nghiệp',              'backlog',     'mai',  'adhoc',     false, true,   5, 28,   0,  4.0)
) as v(code, title, status, who, wtype, imp, urg, d_start, d_due, prog, est)
where not exists (select 1 from public.tasks t where t.dept_id = 'd1' and t.code = v.code);

-- Dời hạn T-002 một lần, để khối 4c của bộ test có cái mà kết luận.
-- Trigger tasks_apply_rules sẽ tự tăng due_changes; không ghi tay cột đó được.
update public.tasks
   set due_date = current_date + 21
 where dept_id = 'd1' and code = 'T-002' and due_changes = 0;


-- =============================================================================
--  E. TÓM TẮT + KIỂM LẠI CHÍNH TRIGGER
-- =============================================================================
do $$
declare n_p int; n_t int; n_e int; dc int; bd date; dd date;
begin
  select count(*) into n_p from public.people    where dept_id = 'd1';
  select count(*) into n_t from public.tasks     where dept_id = 'd1';
  select count(*) into n_e from public.task_events;
  raise notice 'C-D/ĐẠT: % nhân sự · % việc · % dòng nhật ký.', n_p, n_t, n_e;

  -- hạn gốc phải tự chốt lúc insert
  select baseline_due_date, due_date, due_changes into bd, dd, dc
    from public.tasks where dept_id = 'd1' and code = 'T-002';
  if bd is null then
    raise exception 'E/HỎNG: baseline_due_date không tự chốt lúc insert — trigger không chạy.';
  end if;
  if dc < 1 then
    raise exception 'E/HỎNG: dời hạn T-002 mà due_changes vẫn % — trigger không đếm.', dc;
  end if;
  if bd = dd then
    raise exception 'E/HỎNG: hạn gốc chạy theo hạn mới (% = %) — hạn gốc không được khoá.', bd, dd;
  end if;
  raise notice 'E/ĐẠT: hạn gốc % giữ nguyên trong khi hạn mới là %, due_changes = %.', bd, dd, dc;

  if n_e = 0 then
    raise exception 'E/HỎNG: có % việc mà nhật ký trống — trigger log_task_event không chạy.', n_t;
  end if;
  raise notice 'E/ĐẠT: nhật ký tự ghi. Xong — chạy tiếp db/rls-tests.sql, bắt đầu từ KHỐI 0.';
end $$;


-- =============================================================================
--  F. BẢNG TÓM TẮT — câu lệnh cuối cùng, CỐ Ý trả về dòng
--     SQL Editor không phải lúc nào cũng hiện NOTICE. Nếu chỉ dựa vào NOTICE thì
--     bạn lại thấy "Success. No rows returned" y như lần áp schema và không biết
--     có thật sự chạy không. Bảng dưới đây thì chắc chắn hiện.
-- =============================================================================
select
  (select count(*) from public.people     where dept_id = 'd1')            as nhan_su,
  (select count(*) from public.objectives where dept_id = 'd1')            as noi_dung_ke_hoach,
  (select count(*) from public.tasks      where dept_id = 'd1')            as viec,
  (select count(*) from public.task_events)                                as dong_nhat_ky,
  (select count(*) from public.people     where user_id is not null)       as da_cap_tai_khoan,
  (select count(*) from pg_policies       where schemaname = 'public')     as so_policy,
  (select baseline_due_date from public.tasks where dept_id='d1' and code='T-002') as t002_han_goc,
  (select due_date          from public.tasks where dept_id='d1' and code='T-002') as t002_han_hien_tai,
  (select due_changes       from public.tasks where dept_id='d1' and code='T-002') as t002_so_lan_doi_han;
