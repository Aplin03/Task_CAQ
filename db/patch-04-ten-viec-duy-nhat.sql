-- =============================================================================
--  patch-04 — TÊN VIỆC PHẢI DUY NHẤT TRONG MỖI PHÒNG
-- =============================================================================
--
--  VÌ SAO
--    Ô "Phụ thuộc" trong card công việc nay cho chọn theo TÊN việc thay vì gõ mã
--    (T-001 khó nhớ). Hai việc trùng tên thì dropdown hiện ra hai dòng y hệt
--    nhau — chọn dòng nào cũng không biết mình vừa chọn việc nào. Vậy nên tên
--    việc phải khác nhau.
--
--    Giao diện đã chặn sẵn khi bấm Lưu. Nhưng JavaScript KHÔNG phải hàng rào:
--    ai gọi thẳng REST API vẫn ghi trùng được. File này dựng hàng rào thật ở
--    Postgres.
--
--  SO TRÙNG THẾ NÀO
--    Bỏ khoảng trắng đầu/cuối, gộp nhiều khoảng trắng thành một, không phân biệt
--    HOA/thường. Khớp đúng hàm normTitle() trong app.js — lệch nhau là giao diện
--    cho lưu mà database từ chối, hoặc ngược lại.
--
--  PHẠM VI
--    Theo TỪNG PHÒNG (dept_id), không phải toàn hệ thống: hai phòng khác nhau
--    cùng có việc "Họp giao ban" là chuyện bình thường.
--    Chỉ tính việc CHƯA XOÁ (deleted = false). Việc đã xoá mềm giữ tên cũ cũng
--    không sao, và không nên chặn người ta dùng lại tên của một việc đã bỏ.
--
--  CÁCH CHẠY
--    Chạy KHỐI 1 trước để xem có đang trùng tên không.
--    Hết trùng rồi mới chạy KHỐI 2. Chạy ngược lại thì khối 2 sẽ báo lỗi và
--    không tạo được chỉ mục — mất công chứ không hỏng gì.
-- =============================================================================


-- =============================================================================
--  KHỐI 1 — SOI TRƯỚC. Chỉ đọc, không sửa gì.
-- =============================================================================

select t.dept_id,
       lower(regexp_replace(btrim(t.title), '\s+', ' ', 'g')) as ten_da_chuan_hoa,
       count(*)                                               as so_viec,
       string_agg(t.code || ' = "' || t.title || '"', '  |  ' order by t.code) as cac_viec
  from public.tasks t
 where t.deleted = false
 group by 1, 2
having count(*) > 1
 order by count(*) desc, 1, 2;

--  KHÔNG RA DÒNG NÀO  -> không trùng, chạy thẳng KHỐI 2.
--  RA VÀI DÒNG        -> mỗi dòng là một nhóm việc trùng tên. Vào app đổi tên
--                        cho khác nhau, rồi chạy lại khối này tới khi rỗng.
--                        Đừng đổi tên bằng SQL ở đây: đổi trong app thì có ghi
--                        nhật ký, biết ai đổi và đổi lúc nào.


-- =============================================================================
--  KHỐI 2 — DỰNG HÀNG RÀO. Chạy khi khối 1 đã rỗng.
-- =============================================================================

begin;

do $$
declare so_trung int;
begin
  select count(*) into so_trung from (
    select 1 from public.tasks
     where deleted = false
     group by dept_id, lower(regexp_replace(btrim(title), '\s+', ' ', 'g'))
    having count(*) > 1
  ) x;

  if so_trung > 0 then
    raise exception 'DUNG LAI: con % nhom viec trung ten. Chay KHOI 1 de xem la nhung viec nao, doi ten trong app roi quay lai.', so_trung;
  end if;

  raise notice '1/2  Khong con nhom nao trung ten. Dung chi muc...';
end $$;

--  Chỉ mục UNIQUE trên biểu thức. `where deleted = false` làm nó thành partial
--  index: việc đã xoá mềm không chiếm chỗ tên nữa.
create unique index if not exists tasks_ten_duy_nhat_trong_phong
  on public.tasks (dept_id, lower(regexp_replace(btrim(title), '\s+', ' ', 'g')))
  where deleted = false;

do $$
begin
  if not exists (select 1 from pg_indexes
                  where schemaname = 'public' and indexname = 'tasks_ten_duy_nhat_trong_phong') then
    raise exception 'DUNG LAI: tao chi muc xong ma khong thay no dau.';
  end if;
  raise notice '2/2  XONG — tu gio Postgres tu choi viec trung ten trong cung mot phong.';
end $$;

commit;


-- =============================================================================
--  TỰ KIỂM — chạy riêng sau khi commit, đừng tin lời file này nói.
-- =============================================================================
--
--  Phép thử: lấy tên của một việc đang có rồi cố tạo thêm việc trùng tên trong
--  cùng phòng. PHẢI nổ lỗi. Toàn bộ nằm trong begin/rollback nên không để lại gì.
--
--    begin;
--    do $$
--    declare p text; ten text; da_chan boolean := false;
--    begin
--      select dept_id, title into p, ten from public.tasks where deleted = false limit 1;
--      if p is null then raise notice 'Chua co viec nao de thu.'; return; end if;
--      begin
--        insert into public.tasks (code, dept_id, title, status)
--          values ('ZZ-THU-NGHIEM', p, upper(ten) || '  ', 'todo');
--      exception when unique_violation then da_chan := true;
--      end;
--      if da_chan then
--        raise notice 'DAT — Postgres da chan ten trung "%" (ke ca khac HOA/thuong va thua khoang trang).', ten;
--      else
--        raise exception 'HONG — van chen duoc ten trung. Chi muc chua an.';
--      end if;
--    end $$;
--    rollback;
--
--  Lưu ý: phép thử chèn tên VIẾT HOA và THÊM hai khoảng trắng ở cuối — cố ý, để
--  chứng minh chỉ mục so theo tên đã chuẩn hoá chứ không so chuỗi thô.


-- =============================================================================
--  MUỐN GỠ BỎ
-- =============================================================================
--
--    drop index if exists public.tasks_ten_duy_nhat_trong_phong;
--
--  Gỡ xong thì nhớ bỏ luôn phép kiểm uniqueTitleErr() trong app.js, nếu không
--  giao diện vẫn chặn mà database thì không — hai nơi nói hai kiểu.
