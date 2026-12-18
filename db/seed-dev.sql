-- #############################################################################
-- ##  ⛔ ĐỪNG CHẠY FILE NÀY TRÊN PROJECT CHẠY THẬT.                          ##
-- ##                                                                         ##
-- ##  Từ 18/12/2026, project qgsjnn… đã được chốt là database CHẠY THẬT của   ##
-- ##  phòng. File này nhét 6 việc mẫu T-001…T-006 vào, tức là trộn dữ liệu    ##
-- ##  giả vào dữ liệu thật — đúng thứ db/patch-02-don-seed.sql vừa dọn đi.    ##
-- ##  Chạy lại đây là nhét y nguyên 6 việc đó trở lại.                        ##
-- ##                                                                         ##
-- ##  File này chỉ dành cho một project NHÁP mới dựng.                        ##
-- #############################################################################

-- #############################################################################
-- ##  SỬA 4 DÒNG NGAY DƯỚI ĐÂY TRƯỚC KHI BẤM RUN.                            ##
-- ##  Thay chuỗi trong dấu nháy. Giữ nguyên phần còn lại của dòng.            ##
-- ##  Không sửa thì script dừng ngay ở khối B và không ghi gì cả.             ##
-- #############################################################################
begin;   -- cả file chạy trong MỘT giao dịch, xem ghi chú ở cuối file

select set_config('taskboard.email_admin', 'DIEN_EMAIL_ADMIN',      true);  -- email người quyền cao nhất
select set_config('taskboard.ten_admin',   'DIEN_HO_TEN_ADMIN',     true);  -- họ tên đầy đủ người đó
select set_config('taskboard.email_nv',    'DIEN_EMAIL_NHAN_VIEN',  true);  -- email người làm nhân viên
select set_config('taskboard.ten_nv',      'DIEN_HO_TEN_NHAN_VIEN', true);  -- họ tên đầy đủ người đó

-- #############################################################################
-- ##  Hết phần phải sửa. Từ đây xuống không đụng gì.                         ##
-- #############################################################################


-- =============================================================================
--  TaskBoard — kiểm lược đồ + dữ liệu nền cho project NHÁP
--  Chạy SAU db/schema.sql, TRƯỚC db/rls-tests.sql.
-- =============================================================================
--
--  Người thứ nhất thành perm = 'truong_khoi' (quyền cao nhất), người thứ hai
--  thành perm = 'nhan_vien'. Tên đăng nhập tự suy ra từ phần trước dấu @
--  (ho.ten@… → ho.ten), không phải khai riêng.
--
--  ⚠ CHỈ CHẠY TRÊN PROJECT NHÁP. File này ghi dữ liệu giả vào bảng thật.
--
--  ⚠ ĐỪNG COMMIT EMAIL THẬT VÀO FILE NÀY. Repo công khai — email công ty của đồng
--    nghiệp đăng lên GitHub là nguyên liệu sẵn cho thư lừa đảo, và người ta không
--    đồng ý cho đăng. Điền email vào bốn dòng CẤU HÌNH ngay trong SQL Editor,
--    đừng sửa file rồi commit. File trong repo giữ nguyên chỗ trống.
--
--  ĐIỀU KIỆN TRƯỚC — làm trên Dashboard, SQL không làm được:
--    Authentication → Users → "Add user" hai lần, một người làm trưởng phòng,
--    một người làm nhân viên. Email thật thì KHÔNG cần tick Auto Confirm nếu
--    hộp thư nhận được mail xác nhận; không muốn chờ mail thì cứ tick.
--    Mật khẩu từ 8 ký tự, đừng dùng 111.
--
--  CÁCH CHẠY: SQL Editor → dán trọn file → điền 4 dòng dưới → Run một lượt.
-- =============================================================================


-- =============================================================================
--  A. LƯỢC ĐỒ ĐÃ ÁP ĐỦ CHƯA
--     "Success. No rows returned" chỉ nói câu lệnh cuối không trả dòng nào —
--     không nói là đủ 6 bảng, 9 hàm, 4 trigger và RLS bật đủ. Kiểm cho chắc.
-- =============================================================================
do $$
declare
  missing text[] := '{}';
  t text;
  n int;
begin
  foreach t in array array['blocks','departments','people','objectives','tasks','task_events'] loop
    if to_regclass('public.' || t) is null then missing := missing || ('bảng ' || t); end if;
  end loop;

  foreach t in array array['my_person','my_perm','my_dept','is_boss','in_my_scope',
                           'tasks_apply_rules','log_task_event',
                           'guard_people_changes','guard_employee_fields'] loop
    if not exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
                    where ns.nspname = 'public' and p.proname = t) then
      missing := missing || ('hàm ' || t);
    end if;
  end loop;

  foreach t in array array['tasks_apply_rules','tasks_log_event','tasks_guard_employee','people_guard'] loop
    if not exists (select 1 from pg_trigger where tgname = t and not tgisinternal) then
      missing := missing || ('trigger ' || t);
    end if;
  end loop;

  if exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
              where ns.nspname = 'public' and p.proname = 'lock_baseline_due') then
    missing := missing || 'hàm cũ lock_baseline_due vẫn còn (áp nhầm bản cũ?)';
  end if;

  if array_length(missing, 1) is not null then
    raise exception 'LƯỢC ĐỒ THIẾU: %. Áp lại db/schema.sql.', array_to_string(missing, ' · ');
  end if;

  select count(*) into n from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
   where ns.nspname = 'public'
     and c.relname in ('blocks','departments','people','objectives','tasks','task_events')
     and c.relrowsecurity;
  if n <> 6 then
    raise exception 'RLS mới bật trên %/6 bảng — dữ liệu đang hở.', n;
  end if;

  if exists (select 1 from pg_constraint where conname = 'tasks_code_key') then
    raise exception 'A/HỎNG: tasks_code_key vẫn còn — mã việc đang unique toàn cục.';
  end if;
  if to_regclass('public.tasks_code_dept_uidx') is null then
    raise exception 'A/HỎNG: thiếu tasks_code_dept_uidx — mã việc chưa unique theo phòng.';
  end if;

  select count(*) into n from pg_policies where schemaname = 'public';
  raise notice 'A/ĐẠT: 6 bảng · 9 hàm · 4 trigger · RLS 6/6 · % policy · mã việc unique theo phòng.', n;
end $$;


-- =============================================================================
--  B. CẤU HÌNH ĐÃ ĐIỀN CHƯA, VÀ HAI TÀI KHOẢN AUTH CÓ THẬT KHÔNG
-- =============================================================================
do $$
declare e_tp text; e_nv text; u_tp uuid; u_nv uuid;
begin
  e_tp := current_setting('taskboard.email_admin', true);
  e_nv := current_setting('taskboard.email_nv', true);

  -- Hai nguyên nhân KHÁC HẲN NHAU, phải báo khác nhau. Bản trước gộp làm một câu
  -- nên không biết đằng nào mà lần.
  if e_tp like 'DIEN_%' or e_nv like 'DIEN_%' then
    raise exception
      'CHƯA ĐIỀN CẤU HÌNH: 4 dòng ở khối CẤU HÌNH đầu file vẫn đang là chỗ trống (% / %). Thay chuỗi trong dấu nháy bằng email thật rồi Run lại.',
      e_tp, e_nv;
  end if;
  if e_tp is null or e_nv is null then
    raise exception
      'CẤU HÌNH KHÔNG GIỮ ĐƯỢC QUA CÂU LỆNH: set_config đã chạy nhưng current_setting ra null. Nghĩa là mấy câu lệnh không nằm chung một phiên (trình gộp kết nối). Kiểm xem dòng "begin;" ở khối CẤU HÌNH có bị xoá không, và nhớ Run CẢ FILE một lượt chứ đừng bôi đen từng đoạn.';
  end if;
  if e_tp = e_nv then
    raise exception 'Hai email giống nhau (%). Cần hai tài khoản khác nhau mới thử được phân quyền.', e_tp;
  end if;

  select id into u_tp from auth.users where email = e_tp;
  select id into u_nv from auth.users where email = e_nv;
  if u_tp is null or u_nv is null then
    raise exception
      'THIẾU TÀI KHOẢN AUTH — % : % · % : %. Tạo ở Authentication → Users → Add user rồi chạy lại.',
      e_tp, coalesce(u_tp::text, 'CHƯA CÓ'), e_nv, coalesce(u_nv::text, 'CHƯA CÓ');
  end if;

  -- Tên đăng nhập suy ra từ email phải khớp check constraint của people.username
  if split_part(e_tp, '@', 1) !~ '^[a-z0-9_.]+$' or split_part(e_nv, '@', 1) !~ '^[a-z0-9_.]+$' then
    raise exception 'Phần trước dấu @ của email có ký tự lạ, không làm tên đăng nhập được (chỉ cho chữ thường, số, . và _).';
  end if;

  raise notice 'B/ĐẠT: 2 tài khoản auth có thật, tên đăng nhập sẽ là % và %.',
    split_part(e_tp, '@', 1), split_part(e_nv, '@', 1);
end $$;


-- =============================================================================
--  C. NHÂN SỰ — nối people sang auth.users theo email, không dán UUID tay
-- =============================================================================
insert into public.people (user_id, email, dept_id, username, full_name, job_title, perm, team, wip_limit, weekly_cap)
select u.id, u.email, 'd1',
       split_part(u.email, '@', 1),
       nullif(current_setting('taskboard.ten_admin', true), 'DIEN_HO_TEN_ADMIN'),
       'Giám đốc khối', 'truong_khoi', 'Khối', 2, 10
  from auth.users u
 where u.email = current_setting('taskboard.email_admin', true)
on conflict (username) do nothing;

insert into public.people (user_id, email, dept_id, username, full_name, job_title, perm, team, wip_limit, weekly_cap)
select u.id, u.email, 'd1',
       split_part(u.email, '@', 1),
       nullif(current_setting('taskboard.ten_nv', true), 'DIEN_HO_TEN_NHAN_VIEN'),
       'Chuyên viên kế hoạch', 'nhan_vien', 'Kế hoạch', 3, 32
  from auth.users u
 where u.email = current_setting('taskboard.email_nv', true)
on conflict (username) do nothing;


-- =============================================================================
--  D. NỘI DUNG KẾ HOẠCH + VIỆC
--     Gán PIC theo VAI TRÒ, không theo tên người — để file này không phụ thuộc
--     vào việc ai đang giữ tài khoản nào.
--     Cố ý dựng đủ các tình huống rls-tests.sql cần:
--       · việc của nhân viên đang mở  (khối 2, 3, 4)
--       · việc của người khác         (khối 5)
--       · việc đã xong                (thử mở lại)
--       · việc đã dời hạn             (khối 4c mới kết luận được)
-- =============================================================================
insert into public.objectives (dept_id, name, fiscal_year, owner_id)
select 'd1', 'Hoàn tất kế hoạch canh tác 2027', '2026', p.id
  from public.people p
 where p.dept_id = 'd1' and p.perm <> 'nhan_vien'
   and not exists (select 1 from public.objectives where name = 'Hoàn tất kế hoạch canh tác 2027')
 limit 1;

insert into public.tasks (code, dept_id, title, status, pic_id, objective_id, work_type,
                          is_important, is_urgent, start_date, due_date, progress, estimate_hours)
select v.code, 'd1', v.title, v.status::task_status,
       (select id from public.people
         where dept_id = 'd1'
           and case when v.who = 'nv' then perm = 'nhan_vien' else perm <> 'nhan_vien' end
         limit 1),
       (select id from public.objectives where name = 'Hoàn tất kế hoạch canh tác 2027'),
       v.wtype::work_type, v.imp, v.urg,
       current_date - v.d_start, current_date + v.d_due, v.prog, v.est
from (values
  ('T-001', 'Lập dự toán vật tư quý I nông trường Thành Long', 'in_progress', 'nv', 'strategic', true,  true,  20,  7,  40, 24.0),
  ('T-002', 'Rà soát đơn giá phân bón với P. Cung ứng',          'todo',        'nv', 'routine',   true,  false, 10, 14,   0, 16.0),
  ('T-003', 'Tổng hợp sản lượng thu hoạch tháng 11',             'done',        'nv', 'routine',   false, false, 40, -5, 100,  8.0),
  ('T-004', 'Duyệt kế hoạch tưới mùa khô',                       'review',      'tp', 'strategic', true,  true,  15, 10,  70, 12.0),
  ('T-005', 'Cập nhật bản đồ lô thửa sau đo đạc',                'blocked',     'tp', 'support',   false, false, 30, 21,  30, 20.0),
  ('T-006', 'Báo cáo tiến độ gửi Khối Nông nghiệp',              'backlog',     'nv', 'adhoc',     false, true,   5, 28,   0,  4.0)
) as v(code, title, status, who, wtype, imp, urg, d_start, d_due, prog, est)
where not exists (select 1 from public.tasks t where t.dept_id = 'd1' and t.code = v.code);

-- Dời hạn T-002 một lần, để khối 4c của bộ test có cái mà kết luận.
-- Trigger tasks_apply_rules tự tăng due_changes; không ghi tay cột đó được.
update public.tasks
   set due_date = current_date + 21
 where dept_id = 'd1' and code = 'T-002' and due_changes = 0;


-- =============================================================================
--  E. KIỂM LẠI CHÍNH TRIGGER, thay vì tin là nó chạy
-- =============================================================================
do $$
declare n_t int; n_e int; dc int; bd date; dd date; n_nv int; n_tp int;
begin
  select count(*) into n_tp from public.people where dept_id='d1' and perm <> 'nhan_vien';
  select count(*) into n_nv from public.people where dept_id='d1' and perm='nhan_vien';
  if n_tp < 1 or n_nv < 1 then
    raise exception 'E/HỎNG: cần ít nhất 1 sếp (truong_phong hoặc truong_khoi) và 1 nhân viên, đang có %/%.', n_tp, n_nv;
  end if;

  select count(*) into n_t from public.tasks where dept_id = 'd1';
  select count(*) into n_e from public.task_events;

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
  if n_e = 0 then
    raise exception 'E/HỎNG: có % việc mà nhật ký trống — trigger log_task_event không chạy.', n_t;
  end if;

  raise notice 'E/ĐẠT: hạn gốc % đứng yên trong khi hạn mới là %, đã đếm % lần dời. Nhật ký % dòng.',
    bd, dd, dc, n_e;
end $$;


-- =============================================================================
--  F. BẢNG TÓM TẮT — câu lệnh cuối cùng, CỐ Ý trả về dòng
--     SQL Editor không phải lúc nào cũng hiện NOTICE. Bảng này thì chắc chắn hiện.
-- =============================================================================
select
  (select count(*) from public.people     where dept_id = 'd1')        as nhan_su,
  (select count(*) from public.objectives where dept_id = 'd1')        as noi_dung_ke_hoach,
  (select count(*) from public.tasks      where dept_id = 'd1')        as viec,
  (select count(*) from public.task_events)                            as dong_nhat_ky,
  (select count(*) from public.people     where user_id is not null)   as da_cap_tai_khoan,
  (select count(*) from pg_policies       where schemaname = 'public') as so_policy,
  (select baseline_due_date from public.tasks where dept_id='d1' and code='T-002') as t002_han_goc,
  (select due_date          from public.tasks where dept_id='d1' and code='T-002') as t002_han_hien_tai,
  (select due_changes       from public.tasks where dept_id='d1' and code='T-002') as t002_so_lan_doi_han;

commit;
-- =============================================================================
--  VÌ SAO CẢ FILE NẰM TRONG MỘT GIAO DỊCH
--    Bốn dòng CẤU HÌNH đặt giá trị bằng set_config, rồi các khối sau đọc lại bằng
--    current_setting. Hai việc đó chỉ gặp được nhau nếu cùng MỘT PHIÊN kết nối.
--    Supabase đi qua trình gộp kết nối (Supavisor); ở chế độ gộp theo giao dịch,
--    mỗi giao dịch có thể rơi vào một kết nối khác nhau — lúc đó câu lệnh sau không
--    thấy giá trị câu lệnh trước vừa đặt, và khối B báo "CẤU HÌNH KHÔNG GIỮ ĐƯỢC".
--    begin/commit gói tất cả thành một giao dịch nên chắc chắn chung một kết nối.
--    Thêm một cái lợi: có khối nào hỏng thì KHÔNG để lại dữ liệu nửa vời — sửa
--    rồi Run lại từ đầu, không phải dọn tay.
--    Hệ quả: phải Run CẢ FILE một lượt. Bôi đen từng đoạn rồi Run là hỏng.
-- =============================================================================
