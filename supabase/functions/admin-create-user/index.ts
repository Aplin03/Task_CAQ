// =============================================================================
//  admin-create-user — tạo tài khoản cho nhân sự trong phòng
//  TaskBoard · Phòng Kế hoạch – Kỹ thuật, Khối Nông nghiệp (TTC AgriS)
// =============================================================================
//
//  VÌ SAO PHẢI LÀ EDGE FUNCTION, KHÔNG LÀM THẲNG TRONG TRANG WEB
//    Tạo tài khoản và đặt mật khẩu cần service_role key. Key đó bỏ qua sạch RLS:
//    ai cầm được là đọc và sửa được dữ liệu của mọi phòng. Nó CHỈ được nằm ở biến
//    môi trường phía server. Trang index.html chỉ cầm SUPABASE_URL + anon key.
//
//  ĐĂNG NHẬP BẰNG EMAIL CÔNG TY (chốt 18/12/2026)
//    Admin nhập THẲNG email công ty của nhân sự. Bản trước tổng hợp email giả
//    <username>@taskboard.local từ username; bỏ rồi — domain .local không nhận
//    được mail nên quên mật khẩu và đổi mật khẩu đều không làm được.
//    username từ nay chỉ là tên hiển thị ngắn; không khai thì tự lấy phần trước @.
//    email_confirm: true để admin cấp xong là dùng được ngay, không phải chờ
//    nhân sự bấm link trong mail.
//
//  TRIỂN KHAI
//    supabase functions deploy admin-create-user --project-ref <ref>
//    Biến môi trường SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY do Supabase tự cấp
//    cho function, KHÔNG phải tự khai và KHÔNG được commit vào repo.
//
//  ⚠ CHƯA CHẠY THỬ LẦN NÀO. Viết theo schema.sql, chưa deploy, chưa gọi thật.
// =============================================================================

import { createClient } from 'jsr:@supabase/supabase-js@2';

const USERNAME_RE = /^[a-z0-9_.]+$/;          // khớp đúng check constraint của people.username
// Cố tình thô: Supabase Auth mới là chỗ kiểm email thật. Ở đây chỉ chặn mấy thứ
// hiển nhiên sai (thiếu @, có khoảng trắng) để câu báo lỗi dễ hiểu hơn 500.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Perm = 'nhan_vien' | 'truong_phong' | 'truong_khoi';

interface Body {
  email?: string;                 // email công ty — thứ dùng để đăng nhập
  username?: string;              // tên hiển thị ngắn; bỏ trống thì lấy phần trước @
  password?: string;
  full_name?: string;
  dept_id?: string;
  perm?: Perm;
  job_title?: string;
  team?: string;
  wip_limit?: number;
  weekly_cap?: number;
}

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'Chỉ nhận POST.' });

  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    console.error('Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY trong môi trường.');
    return reply(500, { error: 'Hàm chưa được cấu hình đúng.' });
  }

  // service_role: dùng để TRA và GHI. Không bao giờ rời khỏi tiến trình này.
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // ---- 1. Người gọi là ai? ------------------------------------------------
  const authHeader = req.headers.get('Authorization') ?? '';
  const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return reply(401, { error: 'Chưa đăng nhập.' });

  const { data: caller, error: callerErr } = await admin.auth.getUser(jwt);
  if (callerErr || !caller?.user) return reply(401, { error: 'Phiên đăng nhập không hợp lệ.' });

  // Tra bảng people bằng service_role, không qua RLS: người gọi phải tự chứng minh
  // mình là sếp, chứ không tin bất cứ thứ gì gửi lên từ trình duyệt.
  const { data: me, error: meErr } = await admin
    .from('people')
    .select('id, dept_id, perm, active')
    .eq('user_id', caller.user.id)
    .maybeSingle();

  if (meErr) {
    console.error('Lỗi tra people của người gọi:', meErr.message);
    return reply(500, { error: 'Không tra được hồ sơ người gọi.' });
  }
  if (!me || !me.active) return reply(403, { error: 'Tài khoản không còn hiệu lực.' });
  if (me.perm !== 'truong_phong' && me.perm !== 'truong_khoi') {
    return reply(403, { error: 'Chỉ trưởng phòng hoặc trưởng khối mới tạo được tài khoản.' });
  }

  // ---- 2. Đọc và kiểm dữ liệu vào -----------------------------------------
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Nội dung gửi lên không phải JSON hợp lệ.' });
  }

  const email = (body.email ?? '').trim().toLowerCase();
  // username bỏ trống thì lấy phần trước @ của email: ho.ten@cong-ty.vn → ho.ten
  const username = ((body.username ?? '').trim() || email.split('@')[0]).toLowerCase();
  const fullName = (body.full_name ?? '').trim();
  const password = body.password ?? '';
  const deptId = (body.dept_id ?? me.dept_id).trim();
  const perm: Perm = body.perm ?? 'nhan_vien';

  if (!EMAIL_RE.test(email)) {
    return reply(400, { error: 'Email không hợp lệ. Dùng email công ty của nhân sự.' });
  }
  if (!USERNAME_RE.test(username)) {
    return reply(400, {
      error: `Tên hiển thị "${username}" không hợp lệ — chỉ gồm chữ thường, số, dấu chấm và gạch dưới. Phần trước dấu @ của email có ký tự lạ thì phải tự điền tên hiển thị.`,
    });
  }
  if (!fullName) return reply(400, { error: 'Thiếu họ tên.' });
  if (password.length < MIN_PASSWORD) {
    return reply(400, { error: `Mật khẩu phải từ ${MIN_PASSWORD} ký tự trở lên.` });
  }
  if (password === '111') {
    return reply(400, { error: 'Mật khẩu demo "111" không dùng được cho tài khoản thật.' });
  }
  if (!['nhan_vien', 'truong_phong', 'truong_khoi'].includes(perm)) {
    return reply(400, { error: 'Vai trò hệ thống không hợp lệ.' });
  }

  // ---- 3. Người gọi có quyền trên phòng đích không? ------------------------
  // Trưởng phòng: chỉ phòng mình. Trưởng khối: mọi phòng trong khối của mình.
  if (me.perm === 'truong_phong' && deptId !== me.dept_id) {
    return reply(403, { error: 'Trưởng phòng chỉ tạo được tài khoản trong phòng mình.' });
  }
  if (me.perm === 'truong_khoi') {
    const { data: scope, error: scopeErr } = await admin
      .from('departments')
      .select('id, block_id')
      .in('id', [deptId, me.dept_id]);
    if (scopeErr) {
      console.error('Lỗi tra departments:', scopeErr.message);
      return reply(500, { error: 'Không tra được phòng ban.' });
    }
    const target = scope?.find((d) => d.id === deptId);
    const mine = scope?.find((d) => d.id === me.dept_id);
    if (!target) return reply(400, { error: 'Phòng ban không tồn tại.' });
    if (!mine || target.block_id !== mine.block_id) {
      return reply(403, { error: 'Phòng ban này không thuộc khối của bạn.' });
    }
  }

  // ---- 4. Trưởng phòng không cấp được vai trưởng khối ----------------------
  if (perm === 'truong_khoi' && me.perm !== 'truong_khoi') {
    return reply(403, { error: 'Chỉ trưởng khối mới cấp được vai trưởng khối.' });
  }

  // ---- 5. Trùng email hoặc trùng tên hiển thị? ----------------------------
  // Kiểm trước cho câu báo lỗi dễ hiểu; ràng buộc unique ở DB vẫn là chốt cuối.
  // CỐ Ý dùng hai truy vấn .eq() riêng thay vì một .or(`…${email}`): .or() nhận
  // một chuỗi filter, mà dấu phẩy trong email sẽ bị PostgREST đọc thành dấu ngăn
  // điều kiện. .eq() truyền giá trị theo tham số nên không có chuyện đó.
  const { data: dupEmail } = await admin
    .from('people').select('id').eq('email', email).maybeSingle();
  if (dupEmail) return reply(409, { error: `Email "${email}" đã được cấp tài khoản rồi.` });

  const { data: dupUser } = await admin
    .from('people').select('id').eq('username', username).maybeSingle();
  if (dupUser) {
    return reply(409, { error: `Tên hiển thị "${username}" đã có người dùng. Điền tên hiển thị khác.` });
  }

  // ---- 6. Tạo tài khoản auth ----------------------------------------------
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,                       // cấp xong dùng được ngay, không phải chờ mail
    user_metadata: { username, full_name: fullName },
  });
  if (createErr || !created?.user) {
    console.error('Lỗi createUser:', createErr?.message);
    return reply(400, { error: `Không tạo được tài khoản: ${createErr?.message ?? 'lỗi không rõ'}` });
  }

  // ---- 7. Ghi dòng people -------------------------------------------------
  //  Không có giao dịch nào bao được cả auth.users lẫn public.people (hai hệ khác
  //  nhau). Nên nếu bước này hỏng thì phải XOÁ tài khoản auth vừa tạo, không thì
  //  còn lại một user mồ côi: đăng nhập được mà không có hồ sơ, my_person() ra
  //  null, RLS chặn sạch — người dùng thấy trang trắng, không hiểu vì sao.
  const row = {
    user_id: created.user.id,
    email,                                     // bản sao để màn Cài đặt hiển thị
    dept_id: deptId,
    username,
    full_name: fullName,
    perm,
    job_title: (body.job_title ?? '').trim() || '—',
    team: (body.team ?? '').trim() || '—',
    wip_limit: Number.isFinite(body.wip_limit) ? body.wip_limit : 3,
    weekly_cap: Number.isFinite(body.weekly_cap) ? body.weekly_cap : 40,
  };

  const { data: person, error: insErr } = await admin
    .from('people').insert(row).select('id, username, email, full_name, perm, dept_id').single();

  if (insErr) {
    console.error('Lỗi insert people, đang gỡ tài khoản auth vừa tạo:', insErr.message);
    const { error: rollbackErr } = await admin.auth.admin.deleteUser(created.user.id);
    if (rollbackErr) {
      // Gỡ không xong: phải để lại dấu vết rõ ràng cho người vận hành dọn tay.
      console.error(
        `CẦN DỌN TAY: user auth ${created.user.id} (${email}) đã tạo nhưng không có dòng people, và xoá cũng không được: ${rollbackErr.message}`,
      );
      return reply(500, {
        error: 'Tạo tài khoản hỏng giữa chừng và không tự dọn được. Báo người quản trị kiểm Authentication → Users.',
      });
    }
    return reply(400, { error: `Không ghi được hồ sơ nhân sự: ${insErr.message}` });
  }

  return reply(200, { ok: true, person });
});
