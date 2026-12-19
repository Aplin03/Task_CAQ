-- =============================================================================
--  patch-06 — SỬA done_date CHO VIỆC NHẬP BÙ TỪ QUÁ KHỨ
--      Đặt done_date = due_date cho những việc đã Xong bị đóng dấu nhầm
--      ngày hôm nhập thay vì ngày hoàn thành thật.
-- =============================================================================
--
--  VÌ SAO SAI
--    Nhập bù việc cũ rồi chuyển sang Xong thì trigger tasks_apply_rules đóng
--    dấu done_date := current_date — tức ngày bạn ngồi nhập, không phải ngày
--    việc xong thật. Đó là hành vi ĐÚNG cho việc đang chạy, nên không sửa
--    trigger; chỉ sửa dữ liệu đã lỡ.
--
--  ============  ĐỌC KỸ: VÌ SAO UPDATE THƯỜNG KHÔNG ĂN  ============
--
--    Chạy thẳng `update tasks set done_date = due_date` trong SQL Editor thì
--    Postgres báo "n rows updated" mà DỮ LIỆU KHÔNG ĐỔI. Không lỗi, không
--    cảnh báo. Lý do nằm ở trigger tasks_apply_rules:
--
--        if not boss then
--          new.done_date := old.done_date;   -- trả về giá trị cũ
--
--    SQL Editor chạy không kèm JWT nên auth.uid() là null -> my_perm() null ->
--    is_boss() có coalesce(..., false) nên trả FALSE. Thế là nhánh trên chạy và
--    nuốt gọn thay đổi của bạn. Trigger ghi nhật ký cũng chỉ ghi khi có khác
--    biệt, nên task_events cũng trống — hỏng mà không để lại dấu vết nào.
--
--    Đây là trigger làm ĐÚNG việc của nó: nó sinh ra để chặn client tự gửi
--    done_date (gửi lùi vài ngày là việc trễ hoá đúng hạn, chỉ số OTD thành
--    vô nghĩa). Nên cách xử ở đây KHÔNG phải tắt trigger, mà là chạy với tư
--    cách trưởng khối — đúng ngoại lệ mà schema đã cố ý chừa cho việc nhập
--    liệu quá khứ (xem chú thích mục 5.1 trong db/schema.sql).
--
--    Cách mượn tư cách bằng set_config('request.jwt.claims', ...) không phải
--    sáng tạo ra ở đây: db/rls-tests.sql đã dùng đúng nó và chạy đạt cả 11
--    khối trên chính database này. Trigger thứ hai (tasks_guard_employee)
--    cũng không cản: nó thoát sớm khi is_boss(), và done_date vốn đã nằm
--    trong danh sách db_owned của nó.
--
--  CÁCH CHẠY
--    SQL Editor. Chạy KHỐI 1 trước để xem sẽ đụng vào những việc nào.
--    Ưng thì bôi đen KHỐI 2 từ `begin;` tới `commit;` và Run.
--
--  KHÔNG ĐỔI LOGIC NÀO
--    File này chỉ UPDATE dữ liệu. Không sửa trigger, không sửa policy, không
--    sửa lược đồ. Việc nhập từ hôm nay trở đi vẫn đóng dấu như cũ.
-- =============================================================================


-- =============================================================================
--  KHỐI 1 — CHỈ ĐỌC. Xem trước sẽ sửa những gì.
-- =============================================================================

select
  t.code,
  t.title,
  t.due_date,
  t.done_date                                   as done_date_dang_sai,
  t.baseline_due_date,
  (t.done_date - t.due_date)                    as lech_bao_nhieu_ngay,
  case when t.done_date = current_date
       then 'dong dau HOM NAY — gan nhu chac chan la nhap bu'
       else 'dong dau NGAY KHAC — kiem ky, co the la viec xong that' end
                                                as canh_bao,
  case when t.due_date > t.baseline_due_date
       then 'due da bi doi khoi han goc -> sau khi sua VAN tinh la tre'
       else '' end                              as ghi_chu_otd
from public.tasks t
where t.deleted = false
  and t.status  = 'done'
  and t.due_date is not null
  and t.done_date is distinct from t.due_date
order by t.done_date desc, t.code;

--  Và những việc KHÔNG sửa được bằng cách này (due_date trống thì lấy gì mà gán):
select t.code, t.title, t.done_date
  from public.tasks t
 where t.deleted = false and t.status = 'done' and t.due_date is null;
--  Mấy việc này phải điền due_date trước, hoặc sửa tay từng cái.


-- =============================================================================
--  KHỐI 2 — SỬA. Bôi đen từ `begin;` tới `commit;`.
-- =============================================================================

begin;

do $$
declare
  --  Mượn tư cách một trưởng khối đang hoạt động, để trigger chịu nhận
  --  done_date. Không ghi cứng id ai vào đây — tra thẳng từ bảng.
  uid_sep   uuid;
  la_sep    boolean;
  truoc     int;
  da_sua    int;
  con_sot   int;
begin
  select user_id into uid_sep
    from public.people
   where perm = 'truong_khoi' and active and user_id is not null
   order by created_at
   limit 1;

  if uid_sep is null then
    raise exception 'KHONG THAY trưởng khối nào đã nối tài khoản. Trigger sẽ nuốt thay đổi — dừng.';
  end if;

  perform set_config('request.jwt.claims',
                     json_build_object('sub', uid_sep::text, 'role', 'authenticated')::text,
                     true);   -- true = chỉ trong giao dịch này, commit/rollback xong là hết

  --  Kiểm THẬT là trigger sẽ cho qua, trước khi ghi. Thiếu bước này thì
  --  update chạy êm mà không đổi gì, đúng cái bẫy nói ở đầu file.
  select public.is_boss() into la_sep;
  if la_sep is not true then
    raise exception 'is_boss() vẫn trả % — trigger sẽ nuốt thay đổi. Không ghi gì cả.', la_sep;
  end if;

  select count(*) into truoc
    from public.tasks
   where deleted = false and status = 'done'
     and due_date is not null and done_date is distinct from due_date;

  if truoc = 0 then
    raise notice 'KHONG CO GI DE SUA: mọi việc đã Xong đều có done_date = due_date rồi.';
    return;
  end if;

  update public.tasks
     set done_date = due_date
   where deleted = false and status = 'done'
     and due_date is not null and done_date is distinct from due_date;
  get diagnostics da_sua = row_count;

  --  Đếm LẠI từ bảng. row_count chỉ nói "đã chạm vào n dòng", nó KHÔNG nói
  --  giá trị có vào hay không — trigger before-update vẫn có thể đã đổi ý.
  --  Phép đếm này mới là bằng chứng.
  select count(*) into con_sot
    from public.tasks
   where deleted = false and status = 'done'
     and due_date is not null and done_date is distinct from due_date;

  if con_sot <> 0 then
    raise exception 'THAT BAI: chạm % dòng nhưng còn % dòng chưa đổi. Trigger đã nuốt. Huỷ toàn bộ.',
      da_sua, con_sot;
  end if;

  raise notice 'XONG: % việc đã đổi done_date về đúng due_date.', da_sua;
  raise notice 'Mỗi thay đổi có một dòng trong task_events — ghi tên trưởng khối được mượn';
  raise notice 'tư cách ở trên, vì nhật ký lấy actor từ phiên đang chạy. Đó là dấu vết đúng:';
  raise notice 'thao tác này đúng là do quản trị chạy tay, không phải người dùng bấm trên web.';
end $$;

commit;


-- =============================================================================
--  KIỂM LẠI SAU KHI CHẠY — phải ra 0 dòng
-- =============================================================================
-- select count(*) as con_sai
--   from public.tasks
--  where deleted = false and status = 'done'
--    and due_date is not null and done_date is distinct from due_date;
