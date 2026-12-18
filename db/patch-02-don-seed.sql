-- =============================================================================
--  BẢN VÁ 02 — dọn dữ liệu mẫu do db/seed-dev.sql tạo ra
--  Chạy trên project đã chốt là CHẠY THẬT, khi dữ liệu thật mới có vài dòng.
-- =============================================================================
--
--  ⚠ FILE NÀY XOÁ DỮ LIỆU THẬT SỰ, KHÔNG PHẢI XOÁ MỀM.
--    Chạy nguyên xi lần đầu thì nó CHỈ BÁO CÁO, không xoá gì cả. Muốn xoá thật
--    phải tự tay sửa đúng một dòng ở khối XÁC NHẬN bên dưới. Cố ý làm vậy: không
--    có nút undo cho DELETE, và không đáng để một lần Run nhầm cướp mất dữ liệu.
--
--  NÓ XOÁ GÌ
--    · 6 việc mã T-001 … T-006 của phòng d1 — do seed-dev.sql tạo.
--    · Các dòng task_events của đúng 6 việc đó (khoá ngoại on delete cascade tự lo).
--
--  NÓ TUYỆT ĐỐI KHÔNG ĐỤNG VÀO
--    · BẢNG people. Hai dòng nhân sự mà seed-dev.sql tạo ra là NGƯỜI THẬT — nó tra
--      auth.users bằng email để lấy user_id. Xoá đi là khoá chính mình khỏi app.
--      Thông tin chức danh/tổ/WIP nếu seed điền sai thì sửa ở màn Cài đặt.
--    · Việc mã T-007 trở đi. App đánh mã nối tiếp (nextTaskCode), nên mọi việc anh
--      tự tạo đều từ T-007 — chúng nằm ngoài vùng xoá.
--    · Nội dung kế hoạch. Nó KHÔNG tự xoá, vì việc thật của anh có thể đã gắn vào
--      đó rồi. Báo cáo bên dưới liệt kê ra để anh tự quyết, xoá tay ở màn Cài đặt.
--
--  TRƯỚC KHI XÁC NHẬN
--    Đọc kỹ cột da_sua_tay trong báo cáo. "CÓ" nghĩa là việc đó đã bị sửa sau khi
--    seed tạo ra — có thể anh đã dùng nó làm việc thật. Đừng xoá mù.
-- =============================================================================


-- =============================================================================
--  KHỐI XÁC NHẬN — sửa đúng một dòng dưới đây để xoá thật
-- =============================================================================
--  begin; phải đứng TRƯỚC set_config. Tham số đặt với is_local = true chỉ sống
--  trong một giao dịch; gõ ngoài giao dịch thì Postgres bỏ qua không báo gì, và
--  current_setting() ở dưới sẽ đọc ra null. Đúng cái bẫy đã làm hỏng seed-dev.sql.
begin;

do $$ begin
  perform set_config('taskboard.xac_nhan_xoa',

      'KHONG',          -- ←←← đổi thành 'XOA THAT' (viết hoa, không dấu) để xoá.
                        --     Để nguyên 'KHONG' thì file này chỉ báo cáo.

  true);
end $$;
-- ============================ hết phần phải sửa =============================


-- -----------------------------------------------------------------------------
--  1. Xoá — chỉ chạy khi đã xác nhận
-- -----------------------------------------------------------------------------
do $$
declare
  xn text := current_setting('taskboard.xac_nhan_xoa', true);
  n_task int;
  n_ev   int;
begin
  select count(*) into n_task from public.tasks
   where dept_id = 'd1' and code in ('T-001','T-002','T-003','T-004','T-005','T-006');

  select count(*) into n_ev from public.task_events e
   where exists (select 1 from public.tasks t
                  where t.id = e.task_id and t.dept_id = 'd1'
                    and t.code in ('T-001','T-002','T-003','T-004','T-005','T-006'));

  if xn is distinct from 'XOA THAT' then
    raise notice 'CHẾ ĐỘ BÁO CÁO — không xoá gì. Sẽ xoá % việc và % dòng nhật ký nếu xác nhận.', n_task, n_ev;
    return;
  end if;

  if n_task = 0 then
    raise notice 'Không còn việc T-001…T-006 nào — đã dọn rồi, hoặc chưa từng chạy seed.';
    return;
  end if;

  delete from public.tasks
   where dept_id = 'd1' and code in ('T-001','T-002','T-003','T-004','T-005','T-006');

  raise notice 'ĐÃ XOÁ % việc mẫu và % dòng nhật ký đi kèm.', n_task, n_ev;
end $$;


-- -----------------------------------------------------------------------------
--  2. Chốt an toàn — người thật phải còn nguyên
-- -----------------------------------------------------------------------------
--  Xoá nhầm bảng people là hỏng nặng nhất: không ai đăng nhập được nữa, mà lỗi thì
--  chỉ lòi ra ở lần đăng nhập sau. Chặn ngay trong cùng giao dịch, còn rollback được.
do $$
declare n_acc int;
begin
  select count(*) into n_acc from public.people where user_id is not null and active;
  if n_acc = 0 then
    raise exception 'DỪNG: không còn tài khoản nào đã cấp trong bảng people. Giao dịch này bị huỷ.';
  end if;
  raise notice 'An toàn: còn % tài khoản đã cấp.', n_acc;
end $$;


-- -----------------------------------------------------------------------------
--  3. Báo cáo — chạy cả hai chế độ
-- -----------------------------------------------------------------------------
select
  'VIỆC MẪU CÒN LẠI' as muc,
  t.code             as ma,
  t.title            as ten,
  t.status::text     as trang_thai,
  case when t.updated_at > t.created_at + interval '1 minute'
       then 'CÓ — đã sửa sau khi seed tạo, cân nhắc kỹ'
       else 'không' end as da_sua_tay
from public.tasks t
where t.dept_id = 'd1' and t.code in ('T-001','T-002','T-003','T-004','T-005','T-006')

union all
select 'VIỆC CỦA ANH (giữ nguyên)', t.code, t.title, t.status::text, '—'
from public.tasks t
where t.dept_id = 'd1' and t.code not in ('T-001','T-002','T-003','T-004','T-005','T-006')

union all
select 'NỘI DUNG KẾ HOẠCH (không tự xoá)', '—', o.name,
       (select count(*)::text || ' việc đang gắn' from public.tasks x where x.objective_id = o.id),
       'tự quyết ở màn Cài đặt'
from public.objectives o

union all
select 'NHÂN SỰ (không đụng tới)', coalesce(p.username, '—'), p.full_name, p.perm::text,
       case when p.user_id is null then 'chưa cấp tài khoản' else 'đã cấp tài khoản' end
from public.people p

order by 1, 2;

commit;


-- =============================================================================
--  CHẠY XONG RỒI THÌ
--    · Còn thấy dòng "VIỆC MẪU CÒN LẠI" → chưa xoá. Sửa khối XÁC NHẬN rồi Run lại.
--    · Hết dòng đó → đã dọn xong.
--    · Mở app bằng start.cmd, F5, đối chiếu số việc trên Tổng quan cho khớp.
--    · Từ giờ ĐỪNG chạy db/seed-dev.sql trên project này nữa — nó sẽ nhét lại
--      đúng 6 việc vừa xoá. File đó chỉ dành cho project nháp.
-- =============================================================================
