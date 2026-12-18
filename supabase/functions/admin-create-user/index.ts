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
//  SUPABASE AUTH KHÔNG CÓ "TÊN ĐĂNG NHẬP", CHỈ CÓ EMAIL
//    Phòng yêu cầu admin cấp tên đăng nhập, nên username được ánh xạ thành email
//    nội bộ <username>@taskboard.local. Người dùng không bao giờ thấy email này.
//    Domain .local không gửi mail được → phải TẮT "Confirm email" trong
//    Authentication → Providers → Email, và hàm này đặt email_confirm: true.
//
//  TRIỂN KHAI
//    supabase functions deploy admin-create-user --project-ref <ref>
//    Biến môi trường SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY do Supabase tự cấp
//    cho function, KHÔNG phải tự khai và KHÔNG được commit vào repo.
//
//  ⚠ CHƯA CHẠY THỬ LẦN NÀO. Viết theo schema.sql, chưa deploy, chưa gọi thật.
// =============================================================================

import { createClient } from 'jsr:@supabase/supabase-js@2';

const EMAIL_DOMAIN = 'taskboard.local';
const USERNAME_RE = /^[a-z0-9_.]+$/;          // khớp đúng check constraint của people.username
const MIN_PASSWORD = 8;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type Perm = 'nhan_vien' | 'truong_phong' | 'truong_khoi';

interface Body {
  username?: string;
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

  const username = (body.username ?? '').trim().toLowerCase();
  const fullName = (body.full_name ?? '').trim();
  const password = body.password ?? '';
  const deptId = (body.dept_id ?? me.dept_id).trim();
  const perm: Perm = body.perm ?? 'nhan_vien';

  if (!USERNAME_RE.test(username)) {
    return reply(400, { error: 'Tên đăng nhập chỉ gồm chữ thường, số, dấu chấm và gạch dưới.' });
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

  // ---- 5. Trùng tên đăng nhập? --------------------------------------------
  // Kiểm trước cho câu báo lỗi dễ hiểu; ràng buộc unique ở DB vẫn là chốt cuối.
  const { data: dup } = await admin
    .from('people').select('id').eq('username', username).maybeSingle();
  if (dup) return reply(409, { error: `Tên đăng nhập "${username}" đã có người dùng.` });

  // ---- 6. Tạo tài khoản auth ----------------------------------------------
  const email = `${username}@${EMAIL_DOMAIN}`;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,                       // domain .local không nhận mail được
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
    .from('people').insert(row).select('id, username, full_name, perm, dept_id').single();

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
