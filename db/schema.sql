-- =============================================================================
--  TaskBoard — lược đồ Postgres + phân quyền hàng (RLS) cho Supabase
--  Phòng Kế hoạch – Kỹ thuật, Khối Nông nghiệp (TTC AgriS)
-- =============================================================================
--
--  CÁCH CHẠY
--    Supabase Dashboard → SQL Editor → dán trọn file này → Run.
--    Chạy được nhiều lần (idempotent): mọi lệnh đều có IF NOT EXISTS / DROP ... IF EXISTS.
--
--  ⚠ CHƯA CHẠY THỬ LẦN NÀO.
--    File này được viết và rà bằng mắt, nhưng tới thời điểm commit nó chưa từng
--    được áp lên một database thật. Đừng coi là "đã kiểm thử". Việc cần làm ở
--    giai đoạn sau: chạy trên một project Supabase nháp, rồi chạy bộ kiểm thử RLS
--    ở cuối file (mục 9) bằng nhiều tài khoản khác nhau.
--
--  ⚠ SERVICE_ROLE KEY KHÔNG BAO GIỜ ĐƯỢC NẰM TRONG index.html
--    Trang web chỉ được cầm SUPABASE_URL + ANON KEY. service_role key bỏ qua sạch
--    RLS — ai đọc được nó là đọc được, sửa được toàn bộ dữ liệu của mọi phòng.
--    Việc "admin tạo tài khoản và đặt mật khẩu cho nhân viên" BẮT BUỘC phải chạy
--    trong một Supabase Edge Function (key nằm ở biến môi trường phía server),
--    và hàm đó phải tự kiểm người gọi có phải trưởng phòng / trưởng khối không.
--
--  ⚠ SUPABASE AUTH KHÔNG CÓ "TÊN ĐĂNG NHẬP", CHỈ CÓ EMAIL
--    Yêu cầu của phòng là admin cấp tên đăng nhập. Cách làm: bảng public.people
--    giữ cột username, còn tài khoản auth dùng email tổng hợp
--        <username>@taskboard.local
--    Khi đăng nhập, app tra username → email rồi mới gọi signInWithPassword.
--    Người dùng vẫn chỉ nhìn thấy tên đăng nhập. Domain .local là domain nội bộ,
--    không gửi mail được — nên phải TẮT xác nhận email trong Supabase Auth
--    (Authentication → Providers → Email → tắt "Confirm email").
--
-- =============================================================================


-- =============================================================================
--  1. KIỂU DỮ LIỆU
-- =============================================================================

do $$ begin
  create type perm_role as enum ('nhan_vien', 'truong_phong', 'truong_khoi');
exception when duplicate_object then null; end $$;

do $$ begin
  create type task_status as enum
    ('backlog', 'todo', 'in_progress', 'review', 'done', 'blocked', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type work_type as enum ('strategic', 'routine', 'adhoc', 'support');
exception when duplicate_object then null; end $$;

do $$ begin
  create type delay_reason as enum
    ('est_wrong', 'ext_dep', 'no_resource', 'no_input', 'wait_approval', 'scope_change');
exception when duplicate_object then null; end $$;


-- =============================================================================
--  2. BẢNG
-- =============================================================================

create table if not exists public.blocks (
  id          text primary key,                       -- 'k1'
  name        text not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.departments (
  id          text primary key,                       -- 'd1'
  block_id    text not null references public.blocks(id) on delete restrict,
  name        text not null,
  created_at  timestamptz not null default now()
);

-- Một dòng people = một con người = một tài khoản đăng nhập.
-- user_id nối sang auth.users; để null nghĩa là nhân sự đã khai nhưng chưa cấp
-- tài khoản (lúc đó không đăng nhập được, nhưng vẫn gán việc được).
create table if not exists public.people (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid unique references auth.users(id) on delete set null,
  dept_id     text not null references public.departments(id) on delete restrict,
  username    text not null unique
                check (username ~ '^[a-z0-9_.]+$'),   -- khớp đúng luật đang dùng ở index.html
  full_name   text not null,
  job_title   text not null default '—',              -- CHỨC DANH, chữ tự do, chỉ để hiển thị
  perm        perm_role not null default 'nhan_vien', -- VAI TRÒ HỆ THỐNG, thứ quyết định quyền
  team        text not null default '—',
  wip_limit   int  not null default 3  check (wip_limit between 1 and 20),
  weekly_cap  int  not null default 40 check (weekly_cap between 1 and 80),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists people_dept_idx on public.people(dept_id);
create index if not exists people_user_idx on public.people(user_id);

create table if not exists public.objectives (
  id           uuid primary key default gen_random_uuid(),
  dept_id      text not null references public.departments(id) on delete restrict,
  name         text not null,
  fiscal_year  text not null,                          -- "niên độ", ví dụ '2026'
  owner_id     uuid references public.people(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists objectives_dept_idx on public.objectives(dept_id);

create table if not exists public.tasks (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,              -- 'T-001'
  dept_id           text not null references public.departments(id) on delete restrict,
  title             text not null check (length(btrim(title)) > 0),
  description       text,
  status            task_status not null default 'backlog',
  pic_id            uuid references public.people(id) on delete set null,   -- đúng MỘT đầu mối
  coordinators      text,                             -- bộ phận / người phối hợp: CHỮ TỰ DO.
                                                     -- Cố ý không phải khoá ngoại: hay là phòng ban
                                                     -- khác, nhà thầu, người ngoài công ty.
  objective_id      uuid references public.objectives(id) on delete set null,
  work_type         work_type not null default 'routine',
  is_important      boolean not null default false,
  is_urgent         boolean not null default false,
  start_date        date,
  due_date          date,
  baseline_due_date date,          -- ghi MỘT LẦN, không bao giờ sửa (xem trigger mục 5)
  started_date      date,
  done_date         date,
  progress          int  not null default 0 check (progress between 0 and 100),
  estimate_hours    numeric(6,1) check (estimate_hours >= 0),
  actual_hours      numeric(6,1) check (actual_hours   >= 0),
  depends_on        text[] not null default '{}',      -- mã việc, ví dụ {'T-002','T-003'}
  due_changes       int  not null default 0,
  reopen_count      int  not null default 0,
  blocked_reason    text,
  blocked_since     date,
  delay_tag         delay_reason,
  deleted           boolean not null default false,    -- xoá mềm, không DELETE thật
  schema_version    int  not null default 1,
  created_by        uuid references public.people(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint tasks_dates_ok check (start_date is null or due_date is null or due_date >= start_date)
);
create index if not exists tasks_dept_idx   on public.tasks(dept_id) where not deleted;
create index if not exists tasks_pic_idx    on public.tasks(pic_id)  where not deleted;
create index if not exists tasks_status_idx on public.tasks(status)  where not deleted;
create index if not exists tasks_due_idx    on public.tasks(due_date) where not deleted;

-- Nhật ký: ai, lúc nào, đổi gì. Chỉ ghi thêm, không ai sửa và không ai xoá.
create table if not exists public.task_events (
  id         bigserial primary key,
  task_id    uuid not null references public.tasks(id) on delete cascade,
  actor_id   uuid references public.people(id) on delete set null,
  action     text not null,                            -- 'insert' | 'update'
  changes    jsonb not null default '{}'::jsonb,       -- { cột: {from, to} }
  at         timestamptz not null default now()
);
create index if not exists task_events_task_idx on public.task_events(task_id, at desc);


-- =============================================================================
--  3. HÀM PHỤ TRỢ — dùng lại trong mọi policy, khỏi lặp
-- =============================================================================
-- security definer + search_path cố định: policy gọi được mà không cần quyền
-- đọc bảng people, và không bị đánh lừa bằng search_path.

create or replace function public.my_person()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.people where user_id = auth.uid() and active limit 1;
$$;

create or replace function public.my_perm()
returns perm_role language sql stable security definer set search_path = public as $$
  select perm from public.people where user_id = auth.uid() and active limit 1;
$$;

create or replace function public.my_dept()
returns text language sql stable security definer set search_path = public as $$
  select dept_id from public.people where user_id = auth.uid() and active limit 1;
$$;

-- "Sếp" = trưởng phòng trở lên.
create or replace function public.is_boss()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_perm() in ('truong_phong', 'truong_khoi'), false);
$$;

-- Phòng này có nằm trong tầm của tôi không? Trưởng khối: mọi phòng.
create or replace function public.in_my_scope(d text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_perm() = 'truong_khoi' or d = public.my_dept(), false);
$$;


-- =============================================================================
--  4. BẬT RLS
-- =============================================================================

alter table public.blocks       enable row level security;
alter table public.departments  enable row level security;
alter table public.people       enable row level security;
alter table public.objectives   enable row level security;
alter table public.tasks        enable row level security;
alter table public.task_events  enable row level security;

-- Không bảng nào có FORCE: service_role (Edge Function) vẫn đi xuyên được,
-- đó là cách duy nhất để admin tạo tài khoản mới.


-- =============================================================================
--  5. TRIGGER — luật dữ liệu, đặt ở database chứ không ở JavaScript
-- =============================================================================

-- 5.1 baseline_due_date ghi một lần, không bao giờ sửa.
--     Đây là cột làm nên chỉ số đúng hạn (OTD). Cho sửa là mất ý nghĩa đo lường.
create or replace function public.lock_baseline_due()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    -- lần đầu có hạn thì chốt luôn hạn gốc
    if new.baseline_due_date is null then
      new.baseline_due_date := new.due_date;
    end if;
    return new;
  end if;

  if old.baseline_due_date is null then
    -- việc trước đây chưa có hạn: lần đầu đặt hạn thì được phép chốt hạn gốc
    new.baseline_due_date := coalesce(new.baseline_due_date, new.due_date);
  elsif new.baseline_due_date is distinct from old.baseline_due_date then
    raise exception 'baseline_due_date đã chốt (%) — không được sửa. Dời hạn thì đổi due_date.',
      old.baseline_due_date;
  end if;

  -- dời hạn thì đếm, để còn biết việc nào bị đẩy đi đẩy lại
  if new.due_date is distinct from old.due_date and old.baseline_due_date is not null then
    new.due_changes := old.due_changes + 1;
  end if;

  -- mở lại việc đã xong thì tính một lần làm lại
  if old.status = 'done' and new.status <> 'done' then
    new.reopen_count := old.reopen_count + 1;
  end if;

  new.updated_at := now();
  return new;
end $$;

drop trigger if exists tasks_lock_baseline on public.tasks;
create trigger tasks_lock_baseline
  before insert or update on public.tasks
  for each row execute function public.lock_baseline_due();

-- 5.2 Ghi nhật ký mọi lần thêm / sửa việc.
create or replace function public.log_task_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  diff jsonb := '{}'::jsonb;
  col  text;
  oldv jsonb;
  newv jsonb;
begin
  if tg_op = 'INSERT' then
    insert into public.task_events(task_id, actor_id, action, changes)
    values (new.id, public.my_person(), 'insert',
            jsonb_build_object('code', new.code, 'title', new.title, 'status', new.status));
    return new;
  end if;

  foreach col in array array['title','description','status','pic_id','coordinators','objective_id','work_type',
                             'is_important','is_urgent','start_date','due_date','progress',
                             'estimate_hours','actual_hours','blocked_reason','delay_tag','deleted']
  loop
    oldv := to_jsonb(old) -> col;
    newv := to_jsonb(new) -> col;
    if oldv is distinct from newv then
      diff := diff || jsonb_build_object(col, jsonb_build_object('from', oldv, 'to', newv));
    end if;
  end loop;

  if diff <> '{}'::jsonb then
    insert into public.task_events(task_id, actor_id, action, changes)
    values (new.id, public.my_person(), 'update', diff);
  end if;
  return new;
end $$;

drop trigger if exists tasks_log_event on public.tasks;
create trigger tasks_log_event
  after insert or update on public.tasks
  for each row execute function public.log_task_event();


-- =============================================================================
--  6. POLICY — đúng theo ma trận quyền đã chốt với phòng
-- =============================================================================
--
--   Hành động                         | Nhân viên | Trưởng phòng | Trưởng khối
--   ----------------------------------|-----------|--------------|-------------
--   Xem việc cả phòng                 |     ✓     |      ✓       |      ✓
--   Xem việc phòng khác               |     –     |      –       |      ✓
--   Tạo việc mới                      | ✓ PIC=mình|      ✓       |      ✓
--   Sửa việc mình là PIC              |  ✓ 6 ô    |   ✓ mọi ô    |   ✓ mọi ô
--   Sửa việc người khác               |     –     |   ✓ trong phòng |  ✓ mọi phòng
--   Sửa dữ liệu nền (nhân sự, kế hoạch)|    –     |   ✓ trong phòng |  ✓ mọi phòng
--
--   Sáu ô nhân viên được sửa trên việc mình là PIC:
--     status · progress · actual_hours · description · blocked_reason · delay_tag
--   Khoá với nhân viên:
--     title · pic_id · coordinators · start_date · due_date · is_important/is_urgent
--     · objective_id · work_type · estimate_hours · depends_on

-- ---- blocks / departments: ai đăng nhập cũng đọc được, chỉ trưởng khối ghi ----
drop policy if exists blocks_read on public.blocks;
create policy blocks_read on public.blocks
  for select to authenticated using (true);

drop policy if exists blocks_write on public.blocks;
create policy blocks_write on public.blocks
  for all to authenticated
  using (public.my_perm() = 'truong_khoi')
  with check (public.my_perm() = 'truong_khoi');

drop policy if exists departments_read on public.departments;
create policy departments_read on public.departments
  for select to authenticated using (true);

drop policy if exists departments_write on public.departments;
create policy departments_write on public.departments
  for all to authenticated
  using (public.my_perm() = 'truong_khoi')
  with check (public.my_perm() = 'truong_khoi');

-- ---- people ----
drop policy if exists people_read on public.people;
create policy people_read on public.people
  for select to authenticated
  using (public.in_my_scope(dept_id));

drop policy if exists people_insert on public.people;
create policy people_insert on public.people
  for insert to authenticated
  with check (
    public.is_boss()
    and public.in_my_scope(dept_id)
    -- chỉ trưởng khối mới cấp được vai trưởng khối
    and (perm <> 'truong_khoi' or public.my_perm() = 'truong_khoi')
  );

drop policy if exists people_update on public.people;
create policy people_update on public.people
  for update to authenticated
  using (public.is_boss() and public.in_my_scope(dept_id))
  with check (
    public.is_boss()
    and public.in_my_scope(dept_id)
    and (perm <> 'truong_khoi' or public.my_perm() = 'truong_khoi')
  );
-- "Không tự đổi vai trò của chính mình" phải đặt ở trigger chứ không ở policy:
-- một policy trên public.people mà lại select public.people sẽ gọi đệ quy chính nó
-- và Postgres báo lỗi "infinite recursion detected in policy".
create or replace function public.guard_people_changes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.id = public.my_person() and new.perm is distinct from old.perm then
    raise exception 'Không tự đổi vai trò của chính mình.';
  end if;
  if old.perm = 'truong_khoi' and public.my_perm() <> 'truong_khoi' then
    raise exception 'Chỉ trưởng khối mới đổi được thông tin của trưởng khối.';
  end if;
  return new;
end $$;

drop trigger if exists people_guard on public.people;
create trigger people_guard
  before update on public.people
  for each row execute function public.guard_people_changes();

drop policy if exists people_delete on public.people;
create policy people_delete on public.people
  for delete to authenticated
  using (
    public.is_boss()
    and public.in_my_scope(dept_id)
    and id <> public.my_person()
    and perm <> 'truong_khoi'          -- gỡ trưởng khối phải làm qua Edge Function, không làm lỡ tay
  );

-- ---- objectives ----
drop policy if exists objectives_read on public.objectives;
create policy objectives_read on public.objectives
  for select to authenticated
  using (public.in_my_scope(dept_id));

drop policy if exists objectives_write on public.objectives;
create policy objectives_write on public.objectives
  for all to authenticated
  using (public.is_boss() and public.in_my_scope(dept_id))
  with check (public.is_boss() and public.in_my_scope(dept_id));

-- ---- tasks ----
drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks
  for select to authenticated
  using (public.in_my_scope(dept_id));

drop policy if exists tasks_insert on public.tasks;
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (
    public.in_my_scope(dept_id)
    -- nhân viên tự khai việc thì PIC buộc là chính mình
    and (public.is_boss() or pic_id = public.my_person())
  );

-- Hai policy UPDATE tách đôi. Postgres cộng dồn các policy cùng lệnh bằng OR,
-- nên viết riêng "sếp" và "nhân viên" cho dễ đọc và dễ sửa về sau.
drop policy if exists tasks_update_boss on public.tasks;
create policy tasks_update_boss on public.tasks
  for update to authenticated
  using (public.is_boss() and public.in_my_scope(dept_id))
  with check (public.is_boss() and public.in_my_scope(dept_id));

drop policy if exists tasks_update_own on public.tasks;
create policy tasks_update_own on public.tasks
  for update to authenticated
  using (
    not public.is_boss()
    and public.in_my_scope(dept_id)
    and pic_id = public.my_person()
  )
  with check (
    not public.is_boss()
    and public.in_my_scope(dept_id)
    and pic_id = public.my_person()
  );

-- WITH CHECK ở trên mới chỉ chặn được "đổi PIC sang người khác". Chín cột còn
-- lại phải chặn bằng trigger, vì policy không so được giá trị cũ với giá trị mới.
create or replace function public.guard_employee_fields()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  locked text;
begin
  if public.is_boss() then
    return new;                       -- trưởng phòng / trưởng khối: sửa gì cũng được
  end if;

  select string_agg(c, ', ') into locked from (
    select 'tên việc'      as c where new.title          is distinct from old.title
    union all select 'PIC'            where new.pic_id         is distinct from old.pic_id
    union all select 'phối hợp'       where new.coordinators   is distinct from old.coordinators
    union all select 'ngày bắt đầu'   where new.start_date     is distinct from old.start_date
    union all select 'hạn'            where new.due_date       is distinct from old.due_date
    union all select 'ưu tiên'        where new.is_important   is distinct from old.is_important
                                         or new.is_urgent      is distinct from old.is_urgent
    union all select 'nội dung kế hoạch' where new.objective_id is distinct from old.objective_id
    union all select 'loại việc'      where new.work_type      is distinct from old.work_type
    union all select 'ước lượng giờ'  where new.estimate_hours is distinct from old.estimate_hours
    union all select 'phụ thuộc'      where new.depends_on     is distinct from old.depends_on
  ) s;

  if locked is not null then
    raise exception
      'Bạn là nhân viên nên chỉ sửa được trạng thái, tiến độ, giờ thực tế, mô tả, lý do bị chặn và nguyên nhân trễ. Các ô này cần trưởng phòng: %',
      locked;
  end if;
  return new;
end $$;

drop trigger if exists tasks_guard_employee on public.tasks;
create trigger tasks_guard_employee
  before update on public.tasks
  for each row execute function public.guard_employee_fields();

-- Không ai DELETE việc. Xoá là đặt deleted = true, để nhật ký còn nguyên.
-- (Không tạo policy DELETE nào → RLS từ chối mặc định.)

-- ---- task_events: đọc theo phạm vi việc, không ai sửa, không ai xoá ----
drop policy if exists task_events_read on public.task_events;
create policy task_events_read on public.task_events
  for select to authenticated
  using (exists (
    select 1 from public.tasks t
    where t.id = task_events.task_id and public.in_my_scope(t.dept_id)
  ));
-- Không policy INSERT/UPDATE/DELETE: chỉ trigger (security definer) ghi được.


-- =============================================================================
--  7. DỮ LIỆU NỀN — khớp với d1/k1 của bản demo
-- =============================================================================

insert into public.blocks (id, name)
  values ('k1', 'Khối Nông nghiệp')
  on conflict (id) do nothing;

insert into public.departments (id, block_id, name)
  values ('d1', 'k1', 'Phòng Kế hoạch – Kỹ thuật')
  on conflict (id) do nothing;


-- =============================================================================
--  8. TẠO TÀI KHOẢN ĐẦU TIÊN (chạy tay một lần)
-- =============================================================================
--  Vòng gà–trứng: chưa có ai thì không ai có quyền tạo ai. Trưởng phòng đầu tiên
--  phải tạo thủ công:
--
--    a) Dashboard → Authentication → Users → "Add user":
--         Email    : hung@taskboard.local
--         Password : (đặt mật khẩu thật, KHÔNG dùng 111)
--         ✓ Auto Confirm User
--
--    b) Lấy UUID của user vừa tạo, rồi chạy (thay <UUID>):
--
--       insert into public.people (user_id, dept_id, username, full_name, job_title, perm, team, wip_limit, weekly_cap)
--       values ('<UUID>', 'd1', 'hung', 'Nguyễn Văn Hùng', 'Trưởng phòng', 'truong_phong', 'Kế hoạch', 4, 20);
--
--  Từ người thứ hai trở đi: làm trong màn Cài đặt của app, qua Edge Function
--  'admin-create-user' (chưa viết — việc của giai đoạn sau). Edge Function đó phải:
--    1. đọc JWT người gọi, tra public.people, kiểm perm in ('truong_phong','truong_khoi');
--    2. kiểm phòng đích nằm trong tầm của người gọi;
--    3. từ chối nếu người gọi là trưởng phòng mà lại xin cấp vai 'truong_khoi';
--    4. gọi auth.admin.createUser({ email: username || '@taskboard.local', password, email_confirm: true });
--    5. insert dòng public.people tương ứng, cùng một giao dịch với bước 4 nếu được.


-- =============================================================================
--  9. KIỂM THỬ RLS — chạy sau khi áp lược đồ (CHƯA CHẠY LẦN NÀO)
-- =============================================================================
--  Cách làm: trong SQL Editor, giả lập một người đăng nhập rồi thử đọc/ghi.
--
--    -- đóng vai một nhân viên (thay <UUID auth của nhân viên đó)
--    set local role authenticated;
--    set local request.jwt.claims = '{"sub":"<UUID>","role":"authenticated"}';
--
--  Danh sách phải kiểm, mỗi dòng là một kỳ vọng:
--    [ ] nhân viên: select tasks → chỉ ra việc phòng mình
--    [ ] nhân viên: update progress trên việc mình là PIC   → THÀNH CÔNG
--    [ ] nhân viên: update due_date trên việc mình là PIC   → BÁO LỖI (trigger)
--    [ ] nhân viên: update pic_id sang người khác           → BỊ RLS chặn
--    [ ] nhân viên: update bất kỳ trên việc người khác      → 0 dòng bị ảnh hưởng
--    [ ] nhân viên: insert task với pic_id là người khác    → BỊ RLS chặn
--    [ ] nhân viên: insert/update people                    → BỊ RLS chặn
--    [ ] trưởng phòng: update mọi cột trên việc cả phòng    → THÀNH CÔNG
--    [ ] trưởng phòng: select việc phòng d2                 → 0 dòng
--    [ ] trưởng phòng: insert people với perm='truong_khoi' → BỊ RLS chặn
--    [ ] trưởng phòng: update perm của chính mình           → BỊ RLS chặn
--    [ ] trưởng khối: select việc phòng d2                  → ra dòng
--    [ ] mọi vai: update baseline_due_date                  → BÁO LỖI (trigger)
--    [ ] mọi vai: delete from tasks                         → 0 dòng (không có policy)
--    [ ] mọi vai: insert/update/delete task_events          → BỊ RLS chặn
--    [ ] task_events có dòng mới sau mỗi lần update tasks
-- =============================================================================
