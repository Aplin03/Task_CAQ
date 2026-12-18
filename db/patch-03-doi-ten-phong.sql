-- =============================================================================
--  patch-03 — ĐỔI TÊN PHÒNG BAN (d1)
--      'Phòng Kế hoạch – Kỹ thuật'  →  'Phòng Quản lý & Giám sát CAQ'
-- =============================================================================
--
--  CÁCH CHẠY
--    Supabase Dashboard → SQL Editor → dán trọn file này → Run.
--    Chạy nhiều lần được: lần hai trở đi sẽ báo "đã đúng tên rồi" và không làm gì.
--
--  TẠI SAO CẦN FILE NÀY
--    db/schema.sql đã sửa sẵn tên mới, NHƯNG dòng insert ở đó là
--    `on conflict (id) do nothing` — chạy lại schema.sql sẽ KHÔNG đổi tên hàng đã
--    tồn tại. Sửa schema.sql chỉ có tác dụng với database cài mới. Database đang
--    chạy thì phải update, tức là file này.
--
--  ĐỔI TÊN AN TOÀN ĐẾN MỨC NÀO
--    An toàn. `departments.id` vẫn là 'd1'; mọi khoá ngoại (people.dept_id,
--    tasks.dept_id, objectives.dept_id) trỏ vào `id` chứ không trỏ vào `name`,
--    nên không có dòng dữ liệu nào bị mồ côi. Trong app, tên phòng chỉ dùng để
--    HIỂN THỊ (app.js đọc DEPT[...].name) — không có chỗ nào so khớp theo tên.
--    Đảo ngược: chạy lại file này với tên cũ ở biến TEN_MOI bên dưới.
--
--  AI CHẠY ĐƯỢC
--    SQL Editor chạy với quyền chủ bảng nên luôn được. Trong app thì chỉ hạng
--    'truong_khoi' mới ghi được bảng departments (policy departments_write).
-- =============================================================================

begin;

do $$
declare
  ID_PHONG  constant text := 'd1';
  TEN_MOI   constant text := 'Phòng Quản lý & Giám sát CAQ';
  ten_cu    text;
  so_dong   int;
begin
  select name into ten_cu from public.departments where id = ID_PHONG;

  if ten_cu is null then
    raise exception 'KHONG THAY phòng id=%. Kiểm lại bảng departments trước khi chạy.', ID_PHONG;
  end if;

  if ten_cu = TEN_MOI then
    raise notice '1/3  Tên đã đúng rồi: "%". Không sửa gì.', ten_cu;
    return;
  end if;

  raise notice '1/3  Tên cũ : "%"', ten_cu;

  update public.departments set name = TEN_MOI where id = ID_PHONG;
  get diagnostics so_dong = row_count;

  if so_dong <> 1 then
    raise exception 'DUNG LAI: update chạm % dòng, lẽ ra phải đúng 1.', so_dong;
  end if;

  raise notice '2/3  Tên mới: "%"', TEN_MOI;
  raise notice '3/3  XONG — đã đổi 1 dòng. Tải lại trang web để thấy tên mới.';
end $$;

commit;


-- =============================================================================
--  KIỂM LẠI — chạy riêng khối này sau khi commit để tự nhìn thấy kết quả,
--  thay vì tin vào lời file này nói.
-- =============================================================================
--
--    select d.id, d.name as ten_phong, b.name as ten_khoi,
--           (select count(*) from public.people      p where p.dept_id = d.id) as so_nhan_su,
--           (select count(*) from public.tasks       t where t.dept_id = d.id) as so_viec,
--           (select count(*) from public.objectives  o where o.dept_id = d.id) as so_noi_dung
--      from public.departments d
--      join public.blocks b on b.id = d.block_id
--     where d.id = 'd1';
--
--    Mong đợi: ten_phong = 'Phòng Quản lý & Giám sát CAQ', và ba cột đếm GIỮ
--    NGUYÊN đúng như trước khi chạy patch. Lệch một con số nào là có chuyện.


-- =============================================================================
--  CÒN MỘT THỨ NỮA, VÀ ĐÂY LÀ QUYẾT ĐỊNH CỦA BẠN — patch này KHÔNG tự đụng vào
-- =============================================================================
--
--  Bảng people có cột `team` (tổ/nhóm bên trong phòng), khác với tên phòng. Khi
--  tạo tài khoản theo hướng dẫn ở db/schema.sql mục 8, cột này được điền
--  'Kế hoạch' — lấy theo tên phòng cũ. Đổi tên phòng KHÔNG tự đổi nó.
--
--  Xem hiện trạng:
--
--    select team, count(*) from public.people group by team order by 2 desc;
--
--  `team` dùng để nhóm người trong màn Bảng việc. Nếu phòng mới không chia tổ
--  thì đặt hết về '—' (giá trị mặc định của cột):
--
--    update public.people set team = '—' where team = 'Kế hoạch';
--
--  Nếu có chia tổ thật thì đặt đúng tên tổ, đừng để tên phòng ở đây — phòng đã
--  có cột riêng rồi, nhét tên phòng vào `team` là màn Bảng việc gom tất cả vào
--  một nhóm duy nhất, mất ý nghĩa.
