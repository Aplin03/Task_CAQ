-- =============================================================================
--  patch-07 — CÔNG VIỆC ĐỊNH KỲ
--      Thêm 2 cột vào tasks để một việc biết mình lặp theo chu kỳ nào,
--      và các kỳ của cùng một chuỗi nhận ra nhau.
-- =============================================================================
--
--  LÀM GÌ
--    recur        chu kỳ: tuan | hai_tuan | thang | quy | nam. null = không lặp.
--    recur_group  mã chuỗi. Mọi kỳ của cùng một việc định kỳ dùng chung một mã.
--                 "Kỳ mới nhất" = dòng có due_date lớn nhất trong nhóm, chưa xoá.
--
--  KHÔNG LÀM GÌ
--    Không thêm bảng. Không thêm cấp (không có task lớn / task nhỏ). Không đụng
--    objectives, RLS policy, tasks_apply_rules hay guard_employee_fields.
--
--    guard_employee_fields() KHÔNG cần sửa, và đừng sửa: hai cột mới không nằm
--    trong mảng `editable` cũng không nằm trong `db_owned`, nên nhân viên đổi
--    chu kỳ sẽ bị nó chặn — đúng ý muốn. Thêm chúng vào `db_owned` cho "gọn" là
--    vô tình mở quyền cho nhân viên tự đổi chu kỳ việc.
--
--  VÌ SAO text + check CHỨ KHÔNG PHẢI enum
--    Lược đồ này đã có 4 enum. Thêm một giá trị vào enum Postgres về sau là cả
--    một cuộc di trú; sửa ràng buộc check thì một câu lệnh. Danh sách chu kỳ là
--    thứ nhiều khả năng còn đổi (6 tháng? 10 ngày?), nên để nó mềm.
--
--  CÁCH CHẠY
--    SQL Editor → dán trọn file → Run. Chạy lại nhiều lần được.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
--  1/3  Hai cột
-- ---------------------------------------------------------------------------
alter table public.tasks add column if not exists recur       text;
alter table public.tasks add column if not exists recur_group uuid;

comment on column public.tasks.recur is
  'Chu ky lap: tuan|hai_tuan|thang|quy|nam. null = khong lap.';
comment on column public.tasks.recur_group is
  'Ma chuoi: moi ky cua cung mot viec dinh ky dung chung mot ma.';

-- ---------------------------------------------------------------------------
--  2/3  Ràng buộc giá trị. `add constraint` không có `if not exists`,
--       nên phải tự hỏi catalog — nếu không, chạy lần hai là đổ.
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.tasks'::regclass
       and conname  = 'tasks_recur_ok'
  ) then
    alter table public.tasks add constraint tasks_recur_ok
      check (recur is null or recur in ('tuan','hai_tuan','thang','quy','nam'));
    raise notice '1/3 Da them rang buoc tasks_recur_ok.';
  else
    raise notice '1/3 Rang buoc tasks_recur_ok da co san, bo qua.';
  end if;
end $$;

-- Chỉ mục để tìm "kỳ mới nhất của một chuỗi" không phải quét cả bảng.
create index if not exists tasks_recur_group_idx
  on public.tasks (recur_group, due_date desc)
  where recur_group is not null and deleted = false;

-- ---------------------------------------------------------------------------
--  3/3  Nhật ký phải thấy hai cột mới.
--
--       ĐÂY LÀ CHỖ DỄ QUÊN NHẤT CỦA CẢ PATCH NÀY. log_task_event() duyệt một
--       MẢNG CỘT GHI CỨNG; cột nào không có tên trong mảng thì đổi giá trị mà
--       task_events không ghi lại dòng nào. Tức là ai đó đổi chu kỳ của một
--       việc và không để lại dấu vết nào — hỏng hoàn toàn trong im lặng.
--
--       Phần thân dưới đây chép nguyên từ db/schema.sql, chỉ thêm 'recur' và
--       'recur_group' vào cuối mảng. Sửa hàm này ở schema.sql thì phải sửa cả
--       đây, nếu không chạy patch sẽ lùi hàm về bản cũ.
-- ---------------------------------------------------------------------------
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

  foreach col in array array['code','title','description','status','pic_id','coordinators','objective_id','work_type',
                             'is_important','is_urgent','start_date','due_date','baseline_due_date','progress',
                             'started_date','done_date','due_changes','reopen_count',
                             'estimate_hours','actual_hours','blocked_reason','delay_tag','deleted',
                             'recur','recur_group']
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

do $$ begin raise notice '2/3 Da nap lai log_task_event() co ghi recur + recur_group.'; end $$;

commit;

do $$ begin raise notice '3/3 XONG. Chay khoi kiem duoi day de doi chieu.'; end $$;


-- =============================================================================
--  KIỂM LẠI — chạy riêng khối này sau khi Run ở trên
-- =============================================================================

--  (a) Hai cột đã có chưa, kiểu gì
-- select column_name, data_type, is_nullable
--   from information_schema.columns
--  where table_schema = 'public' and table_name = 'tasks'
--    and column_name in ('recur', 'recur_group');
--  -> phải ra 2 dòng: recur text YES, recur_group uuid YES

--  (b) Ràng buộc đã gắn chưa
-- select conname, pg_get_constraintdef(oid)
--   from pg_constraint
--  where conrelid = 'public.tasks'::regclass and conname = 'tasks_recur_ok';

--  (c) Nhật ký đã biết hai cột mới chưa — phải ra true
-- select pg_get_functiondef('public.log_task_event()'::regprocedure) like '%recur_group%'
--          as nhat_ky_da_ghi_recur;

--  (d) Thử ràng buộc có chặn thật không. Phải NÉM LỖI 23514 (check_violation).
--      Nằm trong begin/rollback nên không để lại gì.
-- begin;
--   do $$
--   begin
--     update public.tasks set recur = 'moi_ngay'
--      where id = (select id from public.tasks where deleted = false limit 1);
--     raise exception 'KHONG DAT: rang buoc da KHONG chan gia tri sai.';
--   exception when check_violation then
--     raise notice 'DAT: rang buoc chan dung gia tri la.';
--   end $$;
-- rollback;
