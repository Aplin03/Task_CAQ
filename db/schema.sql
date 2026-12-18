-- =============================================================================
--  TaskBoard — lược đồ Postgres + phân quyền hàng (RLS) cho Supabase
--  Phòng Quản lý & Giám sát CAQ, Khối Nông nghiệp (TTC AgriS)
-- =============================================================================
--
--  CÁCH CHẠY
--    Supabase Dashboard → SQL Editor → dán trọn file này → Run.
--    Chạy được nhiều lần (idempotent): mọi lệnh đều có IF NOT EXISTS / DROP ... IF EXISTS.
--
--  ✔ ĐÃ ÁP LÊN DATABASE THẬT (18/12/2026) và db/rls-tests.sql chạy ĐẠT cả 11 khối.
--    Trước khi áp, bản rà bằng mắt đã vá 6 lỗi: mã việc unique toàn cục (va nhau
--    khi nhiều phòng) · xoá nhân sự bỏ rơi việc · nhân viên sửa được
--    done_date/due_changes/reopen_count/deleted (phá chỉ số OTD và E2) ·
--    service_role bị trigger coi là nhân viên · nhật ký bỏ sót đúng các cột làm
--    nên chỉ số · quy trình kiểm thử ở mục 9 báo "đạt" giả. Chi tiết: mục 2b,
--    5.1, 6 và db/rls-tests.sql.
--
--    Một khoảng trống còn lại của bộ kiểm thử: khối 7 chưa phủ được nhánh "trưởng
--    phòng KHÔNG cấp được quyền trưởng khối", vì database thật mới có 2 tài khoản
--    và cả hai đều không phải hạng 'truong_phong'. Thêm một tài khoản hạng đó thì
--    khối 7 mới chạy đủ. Đừng đọc "ĐẠT" của khối 7 thành "đã phủ hết".
--
--  ⚠ SERVICE_ROLE KEY KHÔNG BAO GIỜ ĐƯỢC NẰM TRONG index.html
--    Trang web chỉ được cầm SUPABASE_URL + ANON KEY. service_role key bỏ qua sạch
--    RLS — ai đọc được nó là đọc được, sửa được toàn bộ dữ liệu của mọi phòng.
--    Việc "admin tạo tài khoản và đặt mật khẩu cho nhân viên" BẮT BUỘC phải chạy
--    trong một Supabase Edge Function (key nằm ở biến môi trường phía server),
--    và hàm đó phải tự kiểm người gọi có phải trưởng phòng / trưởng khối không.
--
--  ℹ️ ĐĂNG NHẬP BẰNG EMAIL CÔNG TY (chốt 18/12/2026)
--    Supabase Auth không có "tên đăng nhập", chỉ có email. Bản trước lách bằng
--    domain giả <username>@taskboard.local. Nay nhân sự đã có email công ty thật
--    nên bỏ hẳn cách lách đó: người dùng gõ THẲNG email công ty ở ô
--    đăng nhập, app gọi signInWithPassword(email, password), không tra cứu gì.
--
--    Được gì: quên mật khẩu và đổi mật khẩu chạy được ngay, vì email thật nhận
--    được mail — domain .local thì không, và đó là lý do bản trước không làm nổi
--    hai chức năng này. Cũng không cần mở hàm tra username → email gọi được trước
--    khi đăng nhập, vốn là đường cho người ngoài dò ra danh sách email nhân sự.
--
--    people.username vẫn còn, nhưng từ nay chỉ là TÊN HIỂN THỊ NGẮN trong app,
--    không phải thứ để đăng nhập. people.email là bản sao của auth.users.email
--    để màn Cài đặt hiển thị được.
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
                                                      -- nay chỉ còn là TÊN HIỂN THỊ NGẮN, không
                                                      -- phải thứ dùng để đăng nhập (xem mục 8)
  email       text unique                             -- email công ty, thứ dùng để ĐĂNG NHẬP
                check (email is null or position('@' in email) > 1),
                                                      -- null = đã khai nhân sự nhưng chưa cấp tài khoản.
                                                      -- Đây là BẢN SAO để màn Cài đặt hiển thị; nguồn
                                                      -- thật là auth.users.email. Hai chỗ lệch nhau thì
                                                      -- auth.users thắng — đừng sửa cột này bằng tay.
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
  owner_id     uuid references public.people(id) on delete restrict,  -- xem ghi chú ở tasks.pic_id
  created_at   timestamptz not null default now()
);
create index if not exists objectives_dept_idx on public.objectives(dept_id);

create table if not exists public.tasks (
  id                uuid primary key default gen_random_uuid(),
  code              text not null,                     -- 'T-001' — duy nhất THEO PHÒNG, xem mục 2b
  dept_id           text not null references public.departments(id) on delete restrict,
  title             text not null check (length(btrim(title)) > 0),
  description       text,
  status            task_status not null default 'backlog',
  pic_id            uuid references public.people(id) on delete restrict,   -- đúng MỘT đầu mối
                                                     -- restrict: không cho xoá người còn việc,
                                                     -- đúng như README hứa (set null thì việc bị
                                                     -- bỏ rơi lặng lẽ, không ai biết)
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
--  2b. RÀNG BUỘC CHỈNH LẠI — chạy được cả trên DB đã áp bản cũ
-- =============================================================================
--  "create table if not exists" KHÔNG sửa bảng đã tồn tại. Mấy lệnh dưới đây để
--  một DB lỡ áp bản cũ vẫn hội tụ về đúng trạng thái; trên DB mới chúng vô hại.

--  Mã việc duy nhất THEO PHÒNG, không phải toàn hệ thống.
--  Hai phòng cùng đánh T-001 là chuyện bình thường; ràng buộc unique toàn cục sẽ
--  làm phòng thứ hai không tạo nổi việc đầu tiên. Sửa sau khi đã có dữ liệu thì đau,
--  nên chốt ngay bây giờ (demo mới có d1, nhưng schema đã chừa sẵn nhiều phòng).
alter table public.tasks drop constraint if exists tasks_code_key;
create unique index if not exists tasks_code_dept_uidx on public.tasks(dept_id, code);

--  Không cho xoá nhân sự còn việc / còn phụ trách nội dung kế hoạch.
--  README hứa "không xoá được nhân sự còn việc đang gắn" nhưng bản cũ để
--  "on delete set null": việc bị bỏ rơi im lặng, không ai hay. Đổi sang restrict
--  để chính database từ chối, thay vì trông vào JavaScript.
alter table public.tasks      drop constraint if exists tasks_pic_id_fkey;
alter table public.tasks      add  constraint tasks_pic_id_fkey
  foreign key (pic_id)   references public.people(id) on delete restrict;
alter table public.objectives drop constraint if exists objectives_owner_id_fkey;
alter table public.objectives add  constraint objectives_owner_id_fkey
  foreign key (owner_id) references public.people(id) on delete restrict;

--  Cột email (thêm khi chốt "đăng nhập bằng email công ty", xem mục 8).
--  Cố ý để NULL được: nhân sự đã khai nhưng chưa cấp tài khoản thì chưa có email,
--  giống hệt user_id. Thêm dạng nullable nên chạy được cả trên DB đã có dữ liệu.
alter table public.people add column if not exists email text;
do $$ begin
  alter table public.people add constraint people_email_fmt
    check (email is null or position('@' in email) > 1);
exception when duplicate_object then null; end $$;
create unique index if not exists people_email_uidx on public.people(email);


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

-- 5.1 Luật của việc: hạn gốc chốt một lần, và DATABASE sở hữu các cột suy ra.
--
--     ⚠ Vì sao các cột suy ra phải do database tự tính, không nhận từ client:
--     chỉ số đúng hạn (A1 OTD) tính bằng done_date so với baseline_due_date. Bản
--     trước khoá baseline_due_date nhưng để client tự gửi done_date — nghĩa là một
--     nhân viên chỉ cần gửi done_date lùi lại vài ngày là việc trễ biến thành đúng
--     hạn, mà chẳng phạm luật nào. Khoá hạn gốc mà thả ngày hoàn thành thì coi như
--     không khoá gì. Tương tự: due_changes (đếm số lần dời hạn) và reopen_count
--     (đếm làm lại, chỉ số E2) mà client gửi được thì đặt lại về 0 lúc nào cũng xong.
--
--     Nên: started_date · done_date · due_changes · reopen_count do trigger này tính
--     từ chuyển dịch trạng thái. Client gửi gì cũng bị ghi đè.
--
--     Ngoại lệ có chủ ý cho trưởng phòng / trưởng khối: lúc INSERT (nhập việc cũ khi
--     mới triển khai) và khi sửa thẳng ngày trên việc đã xong. Không có ngoại lệ này
--     thì không nhập nổi dữ liệu quá khứ — đúng lúc phòng bắt đầu dùng hệ thống.
create or replace function public.tasks_apply_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  boss boolean := public.is_boss();
begin
  if tg_op = 'INSERT' then
    -- lần đầu có hạn thì chốt luôn hạn gốc
    if new.baseline_due_date is null then
      new.baseline_due_date := new.due_date;
    end if;
    -- khai việc đã xong mà quên ngày: lấy hôm nay
    if new.status = 'done' and new.done_date is null then
      new.done_date := current_date;
    end if;
    new.due_changes  := 0;   -- việc mới thì chưa dời hạn lần nào
    new.reopen_count := 0;   -- và chưa làm lại lần nào, bất kể client gửi gì
    return new;
  end if;

  ---- hạn gốc: ghi một lần ------------------------------------------------
  if old.baseline_due_date is null then
    -- việc trước đây chưa có hạn: lần đầu đặt hạn thì được phép chốt hạn gốc
    new.baseline_due_date := coalesce(new.baseline_due_date, new.due_date);
  elsif new.baseline_due_date is distinct from old.baseline_due_date then
    raise exception 'baseline_due_date đã chốt (%) — không được sửa. Dời hạn thì đổi due_date.',
      old.baseline_due_date;
  end if;

  ---- cột suy ra: nhân viên không được đụng, DB tự tính --------------------
  if not boss then
    new.started_date := old.started_date;
    new.done_date    := old.done_date;
  end if;
  -- hai bộ đếm thì KHÔNG ai gửi được, kể cả sếp: chúng là số liệu đo, không phải dữ liệu nhập
  new.due_changes  := old.due_changes;
  new.reopen_count := old.reopen_count;

  ---- luật chuyển trạng thái ----------------------------------------------
  -- bắt tay làm lần đầu → ghi ngày
  if new.status = 'in_progress' and old.status <> 'in_progress' and new.started_date is null then
    new.started_date := current_date;
  end if;
  -- sang Xong → ghi ngày hoàn thành + đẩy tiến độ lên 100
  if new.status = 'done' and old.status <> 'done' then
    new.done_date := coalesce(new.done_date, current_date);
    new.progress  := 100;
  end if;
  -- kéo khỏi Xong → xoá ngày hoàn thành + tính một lần làm lại (E2)
  if old.status = 'done' and new.status <> 'done' then
    new.done_date    := null;
    new.reopen_count := old.reopen_count + 1;
  end if;

  ---- dời hạn thì đếm, để còn biết việc nào bị đẩy đi đẩy lại --------------
  if new.due_date is distinct from old.due_date and old.baseline_due_date is not null then
    new.due_changes := old.due_changes + 1;
  end if;

  new.updated_at := now();
  return new;
end $$;

-- Tên cũ của bản trước, bỏ đi cho khỏi còn hai trigger cùng chạy.
drop trigger if exists tasks_lock_baseline on public.tasks;
drop function if exists public.lock_baseline_due();

drop trigger if exists tasks_apply_rules on public.tasks;
create trigger tasks_apply_rules
  before insert or update on public.tasks
  for each row execute function public.tasks_apply_rules();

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

  -- Ghi cả cột suy ra (done_date, due_changes, reopen_count, baseline_due_date) và
  -- code: đây đúng là những cột làm nên chỉ số, đổi mà không để lại dấu thì sau này
  -- không truy được số liệu lệch từ đâu ra.
  foreach col in array array['code','title','description','status','pic_id','coordinators','objective_id','work_type',
                             'is_important','is_urgent','start_date','due_date','baseline_due_date','progress',
                             'started_date','done_date','due_changes','reopen_count',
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
  -- service_role (Edge Function admin-create-user, script nhập liệu): không có dòng
  -- people nào khớp. Thoát sớm, nếu không mọi so sánh dưới đây đều ra null và luật
  -- "chỉ trưởng khối sửa được trưởng khối" im lặng không chạy — tưởng có mà không có.
  if public.my_person() is null then
    return new;
  end if;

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

-- WITH CHECK ở trên mới chỉ chặn được "đổi PIC sang người khác". Các cột còn lại
-- phải chặn bằng trigger, vì policy không so được giá trị cũ với giá trị mới.
--
-- ⚠ DANH SÁCH CHO PHÉP, không phải danh sách cấm. Bản trước liệt kê 10 ô bị khoá,
--   nghĩa là ~20 cột còn lại của bảng tasks đều mở toang: nhân viên gửi thẳng API
--   là sửa được done_date (phá chỉ số OTD), due_changes và reopen_count (xoá dấu
--   vết dời hạn / làm lại), deleted (tự xoá mềm việc của mình), created_by, code.
--   Liệt kê cái được phép thì cột thêm về sau mặc định bị khoá — sai về phía an toàn.
create or replace function public.guard_employee_fields()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  -- Sáu ô nhân viên được sửa, đúng bằng README.
  editable constant text[] := array[
    'status', 'progress', 'actual_hours', 'description', 'blocked_reason', 'delay_tag'
  ];
  -- Cột do tasks_apply_rules tự tính: client gửi gì cũng bị ghi đè, nên chúng đổi
  -- giá trị là chuyện bình thường, không tính là người đó sửa.
  db_owned constant text[] := array[
    'started_date', 'done_date', 'due_changes', 'reopen_count',
    'baseline_due_date', 'blocked_since', 'updated_at'
  ];
  changed text[];
begin
  if public.is_boss() then
    return new;                       -- trưởng phòng / trưởng khối: sửa gì cũng được
  end if;

  -- Không có dòng people nào khớp = service_role (Edge Function, script nhập liệu),
  -- không phải nhân viên. Phải thoát sớm, nếu không mọi thao tác admin đều lĩnh
  -- câu báo lỗi "bạn là nhân viên". An toàn, vì một người đăng nhập thường mà
  -- không có dòng people thì my_person() là null → policy tasks_update_own đã chặn
  -- từ trước, trigger này không bao giờ chạy tới.
  if public.my_person() is null then
    return new;
  end if;

  select coalesce(array_agg(j.key order by j.key), '{}'::text[])
    into changed
  from jsonb_each(to_jsonb(new)) as j
  where (to_jsonb(old) -> j.key) is distinct from j.value
    and j.key <> all (editable)
    and j.key <> all (db_owned);

  if array_length(changed, 1) is not null then
    raise exception
      'Bạn là nhân viên nên chỉ sửa được trạng thái, tiến độ, giờ thực tế, mô tả, lý do bị chặn và nguyên nhân trễ. Các cột này cần trưởng phòng: %',
      array_to_string(changed, ', ');
  end if;
  return new;
end $$;

-- ℹ️ Postgres chạy trigger BEFORE theo THỨ TỰ TÊN. Hiện tại:
--      tasks_apply_rules  (a…)  →  tasks_guard_employee  (g…)
--    nghĩa là luật trạng thái tính xong rồi mới tới vòng kiểm quyền. Chỗ này cố ý
--    KHÔNG phụ thuộc thứ tự: mấy cột do trigger kia tính đều nằm trong db_owned nên
--    vòng kiểm bỏ qua, chạy trước hay sau đều ra cùng kết quả. Nếu sau này đổi tên
--    trigger hoặc bỏ cột khỏi db_owned thì phải nghĩ lại chỗ này — nó sẽ hỏng lặng lẽ.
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

-- Lưu ý khi ĐỔI TÊN phòng: `do nothing` nghĩa là chạy lại file này sẽ KHÔNG sửa
-- tên của hàng đã có. Sửa tên ở đây chỉ có tác dụng với database cài mới. Muốn
-- đổi tên trên database đang chạy thì chạy db/patch-03-doi-ten-phong.sql.
insert into public.departments (id, block_id, name)
  values ('d1', 'k1', 'Phòng Quản lý & Giám sát CAQ')
  on conflict (id) do nothing;


-- =============================================================================
--  8. TẠO TÀI KHOẢN ĐẦU TIÊN (chạy tay một lần)
-- =============================================================================
--  Vòng gà–trứng: chưa có ai thì không ai có quyền tạo ai. Trưởng phòng đầu tiên
--  phải tạo thủ công:
--
--    a) Dashboard → Authentication → Users → "Add user":
--         Email    : email công ty thật của người đó
--         Password : (đặt mật khẩu thật, từ 8 ký tự, KHÔNG dùng 111)
--         Tick "Auto Confirm User" nếu không muốn chờ mail xác nhận.
--
--    b) KHÔNG phải chép UUID bằng tay — tra thẳng theo email:
--
--       insert into public.people (user_id, email, dept_id, username, full_name, job_title, perm, team, wip_limit, weekly_cap)
--       select u.id, u.email, 'd1', split_part(u.email, '@', 1),
--              'Họ tên đầy đủ', 'Trưởng phòng', 'truong_phong', 'Kế hoạch', 4, 20
--         from auth.users u
--        where u.email = 'ho.ten@cong-ty.vn';   -- thay bằng email thật
--
--       (Muốn dựng sẵn cả dữ liệu thử thì chạy db/seed-dev.sql, đừng gõ tay câu trên.)
--
--  Từ người thứ hai trở đi: làm trong màn Cài đặt của app, qua Edge Function
--  'admin-create-user' (xem supabase/functions/admin-create-user/index.ts).
--  Hàm đó kiểm theo thứ tự:
--    1. đọc JWT người gọi, tra public.people, kiểm perm in ('truong_phong','truong_khoi');
--    2. kiểm phòng đích nằm trong tầm của người gọi;
--    3. từ chối nếu người gọi là trưởng phòng mà lại xin cấp vai 'truong_khoi';
--    4. gọi auth.admin.createUser({ email, password, email_confirm: true }) — EMAIL THẬT
--       do admin nhập, không tổng hợp từ username nữa;
--    5. insert dòng public.people kèm email; hỏng thì xoá lại tài khoản auth vừa tạo,
--       vì không có giao dịch nào bao được cả auth.users lẫn public.people.


-- =============================================================================
--  9. KIỂM THỬ RLS — chạy sau khi áp lược đồ (CHƯA CHẠY LẦN NÀO)
-- =============================================================================
--  ⚠ BÀI TEST NẰM Ở FILE RIÊNG: db/rls-tests.sql — chạy file đó, đừng chép đoạn
--    dưới đây ra chạy tay.
--
--  ⚠ VÌ SAO: bản trước hướng dẫn gõ thẳng hai dòng "set local" vào SQL Editor.
--    "set local" chỉ có tác dụng BÊN TRONG một giao dịch. Gõ ngoài giao dịch thì
--    Postgres chỉ cảnh báo rồi bỏ qua, câu lệnh tiếp theo vẫn chạy dưới quyền chủ
--    bảng (postgres) — mà chủ bảng BỎ QUA RLS vì các bảng này không bật FORCE.
--    Kết quả: cả 15 phép thử đều "đạt" trong khi chưa kiểm được gì. Đó là kiểu
--    sai tệ nhất — nó báo an toàn trong khi không an toàn.
--    db/rls-tests.sql bọc mỗi phép thử trong begin/rollback và kiểm ngay từ đầu
--    rằng auth.uid() đã thật sự đổi; chưa đổi thì nó dừng, không chạy tiếp.
--
--  Nguyên tắc giả lập một người đăng nhập (phải nằm trong giao dịch):
--
--    begin;
--    set local role authenticated;
--    set local request.jwt.claims = '{"sub":"<UUID>","role":"authenticated"}';
--    ...
--    rollback;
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
--  Thêm sau đợt rà 2026-12-18 (các lỗ vừa vá, phải có test mới coi là vá xong):
--    [ ] nhân viên: update done_date lùi ngày                → BỊ TỪ CHỐI / ghi đè
--    [ ] nhân viên: update due_changes = 0                   → BỊ TỪ CHỐI / ghi đè
--    [ ] nhân viên: update reopen_count = 0                  → BỊ TỪ CHỐI / ghi đè
--    [ ] nhân viên: update deleted = true                    → BỊ TỪ CHỐI
--    [ ] nhân viên: update code                              → BỊ TỪ CHỐI
--    [ ] nhân viên: đổi status sang done                     → done_date = hôm nay, progress = 100
--    [ ] nhân viên: kéo việc khỏi done                       → reopen_count +1, done_date về null
--    [ ] xoá người còn việc đang gắn                         → BÁO LỖI (khoá ngoại restrict)
--    [ ] hai phòng cùng đặt mã T-001                         → THÀNH CÔNG (unique theo phòng)
-- =============================================================================
