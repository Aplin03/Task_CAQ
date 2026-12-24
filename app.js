'use strict';
/* =========================================================================
   TaskBoard — GĐ 3: dữ liệu thật trên Supabase
   Vanilla JS, không build. Thư viện ngoài duy nhất là supabase-js, nằm sẵn trong
   repo ở vendor/ và được index.html nạp bằng thẻ <script> trước file này — không
   tải từ CDN, không nạp động. Mọi dữ liệu đến từ Postgres; trong file không còn
   một dòng dữ liệu giả hay một mật khẩu nào.

   File này TÁCH RỜI index.html là cố ý: nội tuyến lại thì CSP phải mở
   'unsafe-inline' cho script-src. Xem chú thích ở cuối index.html.

   Ranh giới cần nhớ khi sửa file này: JavaScript ở đây chỉ lo GIAO DIỆN. Ai thấy
   gì, ai ghi được gì là do RLS ở Postgres (db/schema.sql). Thêm một lệnh kiểm
   quyền vào đây không làm hệ thống an toàn hơn; bỏ một lệnh kiểm ở đó thì có.
   ========================================================================= */

/* ---------- Thời gian (timezone VN +07:00, không dùng toISOString trần) ---------- */
const DAY = 86400000;
const p2 = n => String(n).padStart(2, '0');
const todayDate = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); })();
const fmt = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const TODAY = fmt(todayDate);
/** D(n): chuỗi yyyy-mm-dd của hôm nay + n ngày */
const D = n => fmt(new Date(todayDate.getTime() + n * DAY));
const parseD = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
/** số ngày từ a đến b (b - a) */
const diffD = (a, b) => Math.round((parseD(b) - parseD(a)) / DAY);
const addD = (s, n) => fmt(new Date(parseD(s).getTime() + n * DAY));
/** đầu tuần (thứ Hai) chứa ngày s */
const weekStart = s => { const d = parseD(s); const w = (d.getDay() + 6) % 7; return fmt(new Date(d.getTime() - w * DAY)); };
const viDate = s => { if (!s) return '—'; const [y, m, d] = s.split('-'); return `${d}/${m}/${y.slice(2)}`; };
const viDateShort = s => { if (!s) return '—'; const [, m, d] = s.split('-'); return `${d}/${m}`; };
const nowStamp = () => { const d = new Date(); return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };

/* ---------- Danh mục ---------- */
/* ---------- Vai trò hệ thống, phòng ban, khối ---------- */
const PERM = {
  nhan_vien:    { rank: 1, label: 'Nhân viên',    hint: 'sửa việc mình là PIC' },
  truong_phong: { rank: 2, label: 'Trưởng phòng', hint: 'toàn quyền trong phòng' },
  truong_khoi:  { rank: 3, label: 'Trưởng khối',  hint: 'toàn quyền mọi phòng' }
};
/* Khối và phòng ban: ĐỂ TRỐNG, đổ từ bảng blocks/departments lúc đăng nhập.
   Cố ý không có giá trị mặc định — một cái tên phòng cứng trong file sẽ hiện ra
   trước khi dữ liệu thật về, và người xem không phân biệt được đâu là thật. */
const BLOCK = {};
const DEPT  = {};

/* ---------- Kết nối Supabase ---------------------------------------------
   App chạy HOÀN TOÀN trên dữ liệu thật. Không còn dữ liệu giả, không còn mật
   khẩu trong file. Không có config.js thì app không chạy — và nói rõ vì sao,
   chứ không im lặng rơi về một bản demo trông y hệt bản thật.

   Xem config.example.js. config.js nằm trong .gitignore: repo này công khai,
   mà thứ duy nhất đứng giữa người cầm anon key và dữ liệu của phòng là RLS. */
const CFG = (window.TASKBOARD_CONFIG && window.TASKBOARD_CONFIG.url && window.TASKBOARD_CONFIG.anonKey)
          ? window.TASKBOARD_CONFIG : null;
let sb = null;                 // client Supabase, tạo lúc khởi động

const STATUS = {
  backlog:     { label: 'Chờ',          kb: 'Chờ' },
  todo:        { label: 'Việc tuần này', kb: 'Việc tuần này' },
  in_progress: { label: 'Đang làm',      kb: 'Đang làm' },
  review:      { label: 'Chờ duyệt',     kb: 'Chờ duyệt' },
  done:        { label: 'Xong',          kb: 'Xong' },
  blocked:     { label: 'Bị chặn',       kb: null },
  cancelled:   { label: 'Đã huỷ',        kb: null }
};
const KB_COLS = ['backlog', 'todo', 'in_progress', 'review', 'done'];
/** trạng thái tính là WIP (việc đang nằm trên tay) */
const WIP_ST = ['in_progress', 'review', 'blocked'];
const OPEN_ST = ['backlog', 'todo', 'in_progress', 'review', 'blocked'];

const WORK_TYPE = {
  chien_luoc: 'Chiến lược',
  van_hanh:   'Vận hành',
  phat_sinh:  'Phát sinh',
  ho_tro:     'Hỗ trợ'            // enum work_type trong Postgres có 'support'; thêm vào đây để
                                  // chế độ THẬT không phải nhét nó vào ô 'Vận hành'
};
const DELAY_TAGS = {
  cho_phe_duyet:      'Chờ phê duyệt',
  thieu_thong_tin:    'Thiếu thông tin đầu vào',
  doi_uu_tien:        'Bị đổi ưu tiên',
  thieu_nguon_luc:    'Thiếu nguồn lực',
  uoc_luong_sai:      'Ước lượng sai',
  phu_thuoc_ben_ngoai:'Phụ thuộc bên ngoài'
};
/** Ô Eisenhower: imp × urg */
const EIS = {
  q1: { key: 'q1', imp: true,  urg: true,  label: 'Q1 · Quan trọng & Khẩn',        note: 'Làm ngay' },
  q2: { key: 'q2', imp: true,  urg: false, label: 'Q2 · Quan trọng, không khẩn',   note: 'Lên lịch — ô tạo giá trị' },
  q3: { key: 'q3', imp: false, urg: true,  label: 'Q3 · Khẩn, không quan trọng',   note: 'Uỷ quyền / gộp' },
  q4: { key: 'q4', imp: false, urg: false, label: 'Q4 · Không quan trọng, không khẩn', note: 'Cân nhắc bỏ' }
};
const eisOf = t => (t.imp ? (t.urg ? 'q1' : 'q2') : (t.urg ? 'q3' : 'q4'));

/* ---------- State ---------- */
let people = [], objectives = [], tasks = [];
let view = 'dash', period = 'q';
let sortKey = 'd', sortDir = 1;

/* ---------- Tiện ích ---------- */
const $  = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = (arr, id) => arr.find(x => x.id === id) || null;
const personOf = id => byId(people, id);
const objOf = id => byId(objectives, id);
const taskOf = id => byId(tasks, id);
const taskOfCode = code => tasks.find(t => t.code === code) || null;   // depends_on + nhật ký dùng MÃ việc
const initials = name => { if (!name) return '?'; const w = name.trim().split(/\s+/); return (w.length === 1 ? w[0].slice(0, 2) : w[w.length - 2][0] + w[w.length - 1][0]).toUpperCase(); };
const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : 0);
const r1 = n => Math.round(n * 10) / 10;
const sum = a => a.reduce((x, y) => x + (y || 0), 0);
function quantile(arr, q) {
  if (!arr.length) return null;
  const a = [...arr].sort((x, y) => x - y);
  const pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? a[lo] : a[lo] + (a[hi] - a[lo]) * (pos - lo);
}

const isOpen   = t => OPEN_ST.includes(t.status);
const isWip    = t => WIP_ST.includes(t.status);
const isDone   = t => t.status === 'done';
const overdueDays = t => (isOpen(t) && t.due && t.due < TODAY) ? diffD(t.due, TODAY) : 0;
const isOverdue = t => overdueDays(t) > 0;
/** trễ so với hạn GỐC khi đã xong */
const slipDays = t => (isDone(t) && t.done && t.baseDue) ? diffD(t.baseDue, t.done) : null;
/** giờ việc còn lại */
const remainHours = t => (t.est == null) ? null : Math.max(0, t.est * (1 - (t.progress || 0) / 100));
const cycleDays = t => (isDone(t) && t.started && t.done) ? Math.max(0, diffD(t.started, t.done)) : null;
const ageDays = t => (isWip(t) && t.started) ? diffD(t.started, TODAY) : null;

/** Các trường bắt buộc để chỉ số đáng tin (E1) */
function hygieneMiss(t) {
  const m = [];
  if (!t.pic) m.push('PIC');
  if (!t.due) m.push('hạn');
  if (!t.obj) m.push('nội dung kế hoạch');
  if (t.est == null) m.push('ước lượng giờ');
  return m;
}

/** Khoảng thời gian của kỳ báo cáo đang chọn */
function periodRange() {
  const d = todayDate;
  if (period === 'm') return { from: fmt(new Date(d.getFullYear(), d.getMonth(), 1)), to: TODAY, label: 'tháng này' };
  if (period === 'q') { const qm = Math.floor(d.getMonth() / 3) * 3; return { from: fmt(new Date(d.getFullYear(), qm, 1)), to: TODAY, label: 'quý này' }; }
  if (period === 'w12') return { from: addD(weekStart(TODAY), -77), to: TODAY, label: '12 tuần' };
  return { from: '0000-01-01', to: TODAY, label: 'tất cả' };
}
const inPeriod = s => { const r = periodRange(); return !!s && s >= r.from && s <= r.to; };

/* ---------- Log + toast (không dùng alert) ---------- */
function log(msg, kind) {
  const el = $('#log');
  const cls = kind === 'err' ? 'e' : kind === 'warn' ? 'w' : kind === 'ok' ? 'o' : '';
  /* Ghi luôn ai đang thao tác — đây chính là thứ bảng task_events sẽ lưu ở bản thật. */
  const who = personOf(ME);
  const line = `[${nowStamp()}]${who ? ' ' + who.name + ' ·' : ''} ${msg}`;
  el.insertAdjacentHTML('afterbegin', `<div class="${cls}">${esc(line)}</div>`);
  $('#logLast').textContent = line;
}
function toast(msg, kind) {
  log(msg, kind);
  const t = document.createElement('div');
  t.className = 'toast' + (kind ? ' ' + kind : '');
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 320); }, 2600);
}
window.addEventListener('error', e => log('Lỗi JS: ' + e.message, 'err'));
/* Mọi hàm ghi đều là async. Nếu một promise nào vỡ mà không ai bắt, phải thấy nó
   trong nhật ký chứ không để im lặng — im lặng là kiểu hỏng khó tìm nhất. */
window.addEventListener('unhandledrejection', e => log('Promise vỡ không ai bắt: ' + errText(e.reason), 'err'));

/* =========================================================================
   BỘ CHỈ SỐ — toàn bộ công thức nằm ở đây, không rải rác trong phần vẽ
   ========================================================================= */
function computeMetrics() {
  const R = periodRange();
  const live = liveTasks().filter(t => t.status !== 'cancelled');
  const open = live.filter(isOpen);
  const doneAll = live.filter(isDone);
  const donePeriod = doneAll.filter(t => inPeriod(t.done));

  /* ---- A. Đúng hạn ---- */
  const doneWithBase = donePeriod.filter(t => t.baseDue && t.done);
  const onTime = doneWithBase.filter(t => t.done <= t.baseDue);
  const A1 = doneWithBase.length ? pct(onTime.length, doneWithBase.length) : null;

  const overdue = open.filter(isOverdue).sort((a, b) => overdueDays(b) - overdueDays(a));
  const overdue7 = overdue.filter(t => overdueDays(t) > 7);
  const slips = doneWithBase.map(slipDays).filter(v => v !== null && v > 0);
  const A3 = doneWithBase.length ? r1(sum(doneWithBase.map(t => Math.max(0, slipDays(t) || 0))) / doneWithBase.length) : null;
  const moved = live.filter(t => (t.dueChanges || 0) > 0);
  const A4 = live.length ? pct(moved.length, live.length) : null;

  /* ---- B. Dòng chảy ---- */
  const w0 = weekStart(TODAY);
  const weeks12 = Array.from({ length: 12 }, (_, i) => addD(w0, (i - 11) * 7));
  const thru = weeks12.map(ws => {
    const we = addD(ws, 6);
    return { label: viDateShort(ws), value: doneAll.filter(t => t.done && t.done >= ws && t.done <= we).length };
  });
  const cycles = donePeriod.map(cycleDays).filter(v => v !== null);
  const cyclesAll = doneAll.map(cycleDays).filter(v => v !== null);
  const B2p50 = quantile(cycles, .5), B2p85 = quantile(cycles, .85);
  const p85ref = quantile(cyclesAll, .85) ?? 14;

  const wipByPic = myPeople().map(p => {
    const list = live.filter(t => t.pic === p.id && isWip(t));
    return { p, n: list.length, limit: p.wip, over: list.length > p.wip, at: list.length === p.wip, list };
  });
  const wipTotal = live.filter(isWip).length;
  const aging = live.filter(t => { const a = ageDays(t); return a !== null && a > p85ref; })
                    .sort((a, b) => ageDays(b) - ageDays(a));

  /* CFD — ước lượng trạng thái theo mốc ngày (GĐ 4 sẽ thay bằng task_events thật) */
  const cfdStates = ['backlog', 'todo', 'in_progress', 'done'];
  const cfd = weeks12.map(ws => {
    const we = addD(ws, 6);
    const c = { backlog: 0, todo: 0, in_progress: 0, done: 0 };
    live.forEach(t => {
      if (t.createdAt && t.createdAt > we) return;
      if (t.done && t.done <= we) c.done++;
      else if (t.started && t.started <= we) c.in_progress++;
      else if (t.start && t.start <= we) c.todo++;
      else c.backlog++;
    });
    return { label: viDateShort(ws), ...c };
  });

  /* ---- C. Tải & con người ---- */
  const loadByPic = myPeople().map(p => {
    const list = live.filter(t => t.pic === p.id && isOpen(t));
    const hrs = sum(list.map(t => remainHours(t) ?? 0));
    return { p, hrs: r1(hrs), weeks: r1(hrs / p.cap), ratio: pct(hrs, p.cap), n: list.length };
  }).sort((a, b) => b.hrs - a.hrs);
  const openByPic = myPeople().map(p => open.filter(t => t.pic === p.id).length);
  const maxPic = Math.max(0, ...openByPic);
  const C2 = open.length ? pct(maxPic, open.length) : null;
  const C2who = people[openByPic.indexOf(maxPic)] || null;

  /* ---- D. Giá trị & ưu tiên ---- */
  const effort = t => t.est ?? 4;
  const eisTot = sum(live.map(effort));
  const eisDist = ['q1', 'q2', 'q3', 'q4'].map(k => {
    const list = live.filter(t => eisOf(t) === k);
    return { key: k, label: EIS[k].label, n: list.length, hrs: sum(list.map(effort)), share: pct(sum(list.map(effort)), eisTot) };
  });
  const D1 = eisDist.find(x => x.key === 'q2').share;

  const dueInPeriod = live.filter(t => inPeriod(t.due));
  const unplanned = dueInPeriod.filter(t => inPeriod(t.createdAt));
  const D2 = dueInPeriod.length ? pct(unplanned.length, dueInPeriod.length) : null;

  const objProg = myObjectives().map(o => {
    const list = live.filter(t => t.obj === o.id);
    const dn = list.filter(isDone).length;
    const active = list.filter(t => isWip(t)).length;
    return { o, n: list.length, done: dn, active, share: pct(dn, list.length), hrs: sum(list.map(t => t.est ?? 0)) };
  });
  const typeMix = Object.keys(WORK_TYPE).map(k => {
    const list = live.filter(t => t.type === k);
    return { key: k, label: WORK_TYPE[k], n: list.length, hrs: sum(list.map(effort)), share: pct(sum(list.map(effort)), eisTot) };
  });

  /* ---- E. Kỷ luật dữ liệu & chất lượng ---- */
  const dirty = live.filter(t => hygieneMiss(t).length > 0);
  const E1 = live.length ? pct(live.length - dirty.length, live.length) : null;
  const reopened = doneAll.filter(t => (t.reopen || 0) > 0);
  const E2 = doneAll.length ? pct(reopened.length, doneAll.length) : null;
  const blocked = live.filter(t => t.status === 'blocked');
  const blockedDays = sum(blocked.map(t => t.blockedSince ? diffD(t.blockedSince, TODAY) : 0));
  const estPairs = doneAll.filter(t => t.est && t.act);
  const E4 = estPairs.length ? r1(sum(estPairs.map(t => t.act)) / sum(estPairs.map(t => t.est))) : null;
  const delayCount = {};
  live.forEach(t => { if (t.delayTag) delayCount[t.delayTag] = (delayCount[t.delayTag] || 0) + 1; });
  const delayTop = Object.entries(delayCount).map(([k, v]) => ({ key: k, label: DELAY_TAGS[k] || k, value: v }))
                         .sort((a, b) => b.value - a.value);

  return {
    R, live, open, doneAll, donePeriod,
    A1, onTime: onTime.length, doneWithBase: doneWithBase.length,
    overdue, overdue7, A3, A4, moved: moved.length,
    thru, cycles, B2p50, B2p85, p85ref, wipByPic, wipTotal, aging, cfd, cfdStates,
    loadByPic, C2, C2who,
    eisDist, D1, D2, unplanned: unplanned.length, dueInPeriod: dueInPeriod.length, objProg, typeMix,
    E1, dirty, E2, reopened: reopened.length, blocked, blockedDays, E4, delayTop
  };
}

/* =========================================================================
   NHẮC VIỆC (alert) — tính từ dữ liệu đang có, không bảng mới, không gửi gì ra ngoài

   HAI LUẬT PHẠM VI, nhớ kỹ trước khi sửa file này:

   1. Mỗi người CHỈ thấy việc mình là PIC. Không phân biệt chức vụ — trưởng khối
      cũng chỉ thấy việc của chính mình, không thấy việc nhân viên. Muốn đôn đốc
      cả phòng thì dùng Bảng việc, không phải cái chuông.
      Ngoại lệ DUY NHẤT: việc chưa gán PIC (luật 'thieu_pic') — không ai là PIC
      của nó nên nó sẽ rơi vào khoảng trống đúng lúc cần chú ý nhất; luật đó báo
      cho người có quyền gán PIC.

   2. Một nhắc việc chỉ hiện nếu người xem SỬA ĐƯỢC nó. Mỗi luật khai một `field`
      — ô cần điền để tắt nhắc — rồi hỏi chính canEditField() đang dùng cho modal.
      Không dựng bảng phân quyền thứ hai; hai bảng sống song song là sớm muộn lệch
      nhau. Báo cho người không sửa được là dạy người ta bỏ qua cái chuông.

   Hệ quả đã biết, KHÔNG phải lỗi: cả 4 ô hygieneMiss() đòi (PIC, hạn, kế hoạch,
   ước lượng giờ) đều nằm ngoài EMP_FIELDS, nên nhóm "thiếu thông tin" không phát
   gì cho nhân viên. Nó chỉ hiện với trưởng phòng/khối trên việc chính họ làm PIC.
   ========================================================================= */

/* =========================================================================
   CÔNG VIỆC ĐỊNH KỲ

   Một việc có `recur` là một việc lặp. Các kỳ của cùng một việc nối với nhau
   bằng `recurGroup`; "kỳ mới nhất" của chuỗi là dòng có hạn lớn nhất.

   App KHÔNG tự sinh việc. Nó chỉ GỢI Ý, và người dùng tạo qua đúng biểu mẫu
   quen thuộc rồi bấm Lưu. Sinh hàng loạt thì Gantt đầy việc chưa ai nhận, và
   sửa mẫu về sau không ảnh hưởng những dòng đã sinh — hai cái dở cùng lúc.
   ========================================================================= */

const RECUR = {
  tuan:     { label: 'Tuần',   ngay: 7  },
  hai_tuan: { label: '2 tuần', ngay: 14 },
  thang:    { label: 'Tháng',  thang: 1 },
  quy:      { label: 'Quý',    thang: 3 },
  nam:      { label: 'Năm',    thang: 12 }
};

/* Báo trước bao nhiêu ngày, theo từng chu kỳ. Cố ý KHÔNG dùng một con số chung:
   nhắc việc hằng năm trước 2 ngày thì vô dụng, mà nhắc việc hằng tuần trước 15
   ngày thì chuông lúc nào cũng sáng và người ta thôi nhìn nó. */
const DAN_TRUOC = { tuan: 2, hai_tuan: 3, thang: 5, quy: 10, nam: 15 };

/** Cộng tháng, KẸP về ngày cuối tháng khi tràn.
 *  31/01 + 1 tháng = 28/02, không phải 03/03. new Date(y, m+1, 31) của
 *  JavaScript tự trôi sang tháng sau — đó là lỗi kinh điển, và nếu để nó trôi
 *  thì việc "cuối tháng" sẽ bò dần sang đầu tháng sau qua từng kỳ. */
function congThang(ngay, soThang) {
  const d = parseD(ngay);
  if (!d) return null;
  const muon = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + soThang, 1);
  const ngayCuoi = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(muon, ngayCuoi));
  return fmt(t);
}

/** Hạn của kỳ kế tiếp, tính từ một hạn cho trước. */
function congKy(ngay, recur) {
  const c = RECUR[recur];
  if (!ngay || !c) return null;
  return c.ngay ? addD(ngay, c.ngay) : congThang(ngay, c.thang);
}

/** Số tuần ISO-8601 và NĂM CỦA TUẦN đó.
 *  Năm của tuần không phải lúc nào cũng là năm trên lịch: 31/12/2029 nằm trong
 *  tuần 01 của 2030. Lấy theo thứ Năm của tuần — đúng định nghĩa ISO. */
function tuanISO(d) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7));
  const nam = t.getFullYear();
  const moc = new Date(nam, 0, 4);
  moc.setDate(moc.getDate() + 3 - ((moc.getDay() + 6) % 7));
  return { tuan: 1 + Math.round((t - moc) / (7 * DAY)), nam };
}

/** Hậu tố kỳ gắn vào tên việc. Nhờ nó mà 52 việc cùng tên gốc vẫn khác tên
 *  nhau, nên chỉ mục unique của patch-04 không chặn, và ô Phụ thuộc phân biệt
 *  được các kỳ — đó đúng là lý do tên việc được bắt phải duy nhất. */
function nhanKy(due, recur) {
  const d = parseD(due);
  if (!d || !RECUR[recur]) return '';
  if (recur === 'tuan' || recur === 'hai_tuan') {
    const w = tuanISO(d);
    return ` — Tuần ${p2(w.tuan)}/${w.nam}`;
  }
  if (recur === 'thang') return ` — T${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
  if (recur === 'quy')   return ` — Q${Math.floor(d.getMonth() / 3) + 1}/${d.getFullYear()}`;
  return ` — ${d.getFullYear()}`;
}

/* Cắt hậu tố kỳ cũ trước khi gắn hậu tố mới. Không có bước này thì kỳ thứ ba
   sẽ mang tên "Kiểm tra sâu bệnh — Tuần 03/2027 — Tuần 04/2027".
   Regex cố ý khít: phải có đúng " — " rồi tới một trong bốn dạng hậu tố, ở
   CUỐI chuỗi. "Kế hoạch 2027" hay "Báo cáo lô B3" không bị đụng tới. */
const HAU_TO_KY = / — (Tuần \d{2}\/\d{4}|T\d{2}\/\d{4}|Q[1-4]\/\d{4}|\d{4})$/;
const tenGoc = s => String(s == null ? '' : s).replace(HAU_TO_KY, '');

/** Tên của việc kỳ kế tiếp. */
const tenKySau = (t, hanSau) => tenGoc(t.title) + nhanKy(hanSau, t.recur);

/** Các chuỗi định kỳ đang tới lúc cần tạo kỳ sau.
 *  Hàm thuần, không đụng DOM — bộ thử gọi thẳng, y như computeMetrics(). */
function goiYDinhKy() {
  if (!session || !ME) return [];

  /* Gom theo chuỗi, giữ lại kỳ có hạn LỚN NHẤT. Kỳ đó là mốc để tính kỳ sau;
     lấy nhầm kỳ cũ thì gợi ý sẽ lặp lại mãi một ngày đã qua.

     CỐ Ý không lọc `t.recur` ở vòng này. Người dùng dừng một chuỗi bằng cách xoá
     chu kỳ trên kỳ MỚI NHẤT. Lọc ở đây thì kỳ đó rơi khỏi nhóm, kỳ cũ hơn lên
     làm mốc, và chuỗi vẫn gợi ý tiếp — tức là cái nút dừng không dừng được gì. */
  const moiNhom = new Map();
  tasks.forEach(t => {
    if (t.deleted || !t.recurGroup || !t.due) return;
    const cu = moiNhom.get(t.recurGroup);
    if (!cu || String(t.due) > String(cu.due)) moiNhom.set(t.recurGroup, t);
  });

  const ra = [];
  moiNhom.forEach(t => {
    if (!t.recur || !RECUR[t.recur]) return;   // kỳ mới nhất đã tắt chu kỳ → chuỗi dừng
    if (t.pic !== ME) return;          // cùng luật phạm vi với mọi nhắc việc khác
    if (!canSeeTask(t)) return;
    const hanSau = congKy(t.due, t.recur);
    if (!hanSau) return;
    /* Còn xa thì im. Quá hạn rồi (số âm) thì VẪN gợi ý — trễ tạo không phải lý
       do để thôi nhắc. */
    if (diffD(TODAY, hanSau) > DAN_TRUOC[t.recur]) return;
    ra.push({ task: t, hanSau, ten: tenKySau(t, hanSau) });
  });
  return ra;
}

/** Dòng chữ nhỏ cạnh ô Chu kỳ: nói rõ kỳ sau rơi vào ngày nào và nhắc trước mấy
 *  ngày. Không có nó thì người ta chọn "Quý" mà không biết mình vừa hẹn ngày nào. */
function ghiChuChuKy(t) {
  if (!t.recur || !RECUR[t.recur]) return 'Việc làm một lần.';
  if (!t.due) return 'Cần có hạn thì mới tính được kỳ sau.';
  return `Kỳ sau: ${viDate(congKy(t.due, t.recur))} · gợi ý trước ${DAN_TRUOC[t.recur]} ngày.`;
}

/** Mở biểu mẫu TẠO VIỆC cho kỳ kế tiếp, đã điền sẵn.
 *  Cố ý KHÔNG ghi thẳng xuống database: mỗi dòng việc vẫn phải do một người
 *  thật xem lại rồi bấm Lưu. */
function moKySau(id) {
  const g = taskOf(id);
  if (!g || !g.recur || !RECUR[g.recur]) { toast('Việc này không có chu kỳ.', 'err'); return; }
  const hanSau = congKy(g.due, g.recur);
  if (!hanSau) { toast('Việc này chưa có hạn nên không tính được kỳ sau.', 'err'); return; }
  toggleBell(false);
  closeSide();
  openModal(null, false, {
    title: tenKySau(g, hanSau),
    pic: g.pic, obj: g.obj, type: g.type, coord: g.coord,
    imp: g.imp, urg: g.urg, est: g.est,
    recur: g.recur, recurGroup: g.recurGroup,
    due: hanSau,
    /* Giữ nguyên khoảng cách bắt đầu → hạn của kỳ trước. Việc kéo dài 10 ngày
       thì kỳ sau cũng nên có 10 ngày, chứ không phải mặc định 7. */
    start: (g.start && g.due) ? addD(hanSau, -diffD(g.start, g.due)) : TODAY
  });
  /* Cố ý KHÔNG chép: status, progress, act, desc, dep, blockedReason, delayTag.
     Chép mấy thứ đó là mang lịch sử của kỳ cũ sang kỳ mới. */
}

const ALERT_CFG = {
  sapDenHan:       3,    // ngày: coi là "sắp đến hạn" khi hạn nằm trong khoảng này
  tienDoThap:      50,   // %: sắp đến hạn mà tiến độ dưới mức này thì cảnh báo sớm
  quaHanLau:       7,    // ngày: quá hạn lâu hơn mức này thì nâng mức cảnh báo
  chanLau:         5,    // ngày: bị chặn lâu hơn mức này thì nhắc
  dangLam0SauNgay: 2     // ngày: bắt tay làm đã lâu mà tiến độ vẫn 0%
};

/** Ba mức, vẽ theo thứ tự này. Khớp với class .alert red/orange/yellow sẵn có. */
const ALERT_SEV = {
  do:   { tone: 'red',    label: 'Quá hạn',         ic: '!' },
  cam:  { tone: 'orange', label: 'Sắp đến hạn',     ic: '◷' },
  vang: { tone: 'yellow', label: 'Thiếu & lệch thông tin', ic: '?' },
  /* Gợi ý, không phải vấn đề. Tông xanh và xếp cuối: nhuộm đỏ một lời mời là
     làm hỏng ý nghĩa của màu đỏ ở ba nhóm trên. */
  dinh_ky: { tone: 'blue', label: 'Việc định kỳ', ic: '↻' }
};

/** Nhãn ô dùng trong câu "cần điền ..." — nói tên ô như người dùng thấy trên màn hình. */
const FIELD_LABEL = {
  delayTag: 'Nguyên nhân trễ', blockedReason: 'Lý do bị chặn', progress: 'Tiến độ',
  status: 'Trạng thái', act: 'Giờ thực tế', pic: 'Đầu mối (PIC)', due: 'Hạn',
  obj: 'Kế hoạch', est: 'Ước lượng giờ'
};

/* Ô mà hygieneMiss() báo thiếu, quy về đúng tên trường trong mã để hỏi canEditField. */
const HYGIENE_FIELD = {
  'PIC': 'pic', 'hạn': 'due', 'nội dung kế hoạch': 'obj', 'ước lượng giờ': 'est'
};

/** Một luật: điều kiện + mức + câu chữ. `field` rỗng nghĩa là nhắc thuần, không ô nào để điền. */
const ALERT_RULES = [
  /* ---- Nhóm 1: quá hạn ---- */
  { ma: 'qua_han_chua_ly_do', sev: 'do', field: 'delayTag',
    khi: t => isOverdue(t) && !t.delayTag,
    chu: t => `Quá hạn ${overdueDays(t)} ngày mà chưa ghi nguyên nhân trễ.` },
  /* Chỉ bắn khi ĐÃ ghi nguyên nhân: chưa ghi thì luật trên đã nói rồi, và câu đó
     còn nói rõ phải làm gì. Hai dòng gần giống nhau trên cùng một việc chỉ làm số
     trên chuông phồng lên mà không thêm thông tin nào. */
  { ma: 'qua_han_lau', sev: 'do', field: null,
    khi: t => overdueDays(t) > ALERT_CFG.quaHanLau && !!t.delayTag,
    chu: t => `Đã ghi nguyên nhân nhưng vẫn quá hạn ${overdueDays(t)} ngày.` },
  { ma: 'chan_chua_ly_do', sev: 'do', field: 'blockedReason',
    khi: t => t.status === 'blocked' && !t.blockedReason,
    chu: () => 'Đang bị chặn mà không ghi lý do — không ai gỡ giúp được.' },
  { ma: 'chan_lau', sev: 'do', field: null,
    khi: t => t.status === 'blocked' && !!t.blockedReason
              && t.blockedSince && diffD(t.blockedSince, TODAY) > ALERT_CFG.chanLau,
    chu: t => `Bị chặn ${diffD(t.blockedSince, TODAY)} ngày rồi, vẫn chưa gỡ được.` },

  /* ---- Nhóm 2: sắp đến hạn ----
     Ba luật này loại trừ nhau theo tiến độ, để mỗi việc chỉ ra ĐÚNG MỘT dòng.
     Tiến độ còn thấp thì câu "tiến độ mới x%" vừa gấp hơn vừa nói rõ phải làm gì,
     nên nó thay cho hai câu nhắc suông kia. */
  { ma: 'sap_han_tien_do_thap', sev: 'cam', field: 'progress',
    khi: t => isOpen(t) && t.due && t.due >= TODAY && diffD(TODAY, t.due) <= ALERT_CFG.sapDenHan
              && (t.progress || 0) < ALERT_CFG.tienDoThap,
    chu: t => t.due === TODAY
      ? `Hạn hôm nay mà tiến độ mới ${t.progress || 0}%.`
      : `Còn ${diffD(TODAY, t.due)} ngày nữa đến hạn, tiến độ mới ${t.progress || 0}%.` },
  { ma: 'han_hom_nay', sev: 'cam', field: null,
    khi: t => isOpen(t) && t.due === TODAY && (t.progress || 0) >= ALERT_CFG.tienDoThap,
    chu: () => 'Hạn là hôm nay.' },
  { ma: 'sap_den_han', sev: 'cam', field: null,
    khi: t => isOpen(t) && t.due && t.due > TODAY && diffD(TODAY, t.due) <= ALERT_CFG.sapDenHan
              && (t.progress || 0) >= ALERT_CFG.tienDoThap,
    chu: t => `Còn ${diffD(TODAY, t.due)} ngày nữa đến hạn.` },

  /* ---- Nhóm 3: thiếu / lệch thông tin ----
     'thieu_thong_tin' KHÔNG nằm ở đây: nó đẻ ra một dòng cho MỖI ô còn trống,
     nên xử lý riêng ở dưới chứ không vừa khuôn một-luật-một-dòng này. */
  { ma: 'dang_lam_0', sev: 'vang', field: 'progress',
    khi: t => t.status === 'in_progress' && (t.progress || 0) === 0
              && t.started && diffD(t.started, TODAY) > ALERT_CFG.dangLam0SauNgay,
    chu: t => `Bắt tay làm ${diffD(t.started, TODAY)} ngày rồi mà tiến độ vẫn 0%.` },
  { ma: 'xong_100_chua_done', sev: 'vang', field: 'status',
    khi: t => (t.progress || 0) === 100 && t.status !== 'done' && t.status !== 'cancelled',
    chu: () => 'Tiến độ 100% nhưng trạng thái chưa chuyển sang Xong.' },
  { ma: 'done_chua_gio', sev: 'vang', field: 'act',
    khi: t => isDone(t) && t.act == null,
    chu: () => 'Đã xong nhưng chưa điền giờ thực tế.' }
];

/**
 * Nhắc việc của NGƯỜI ĐANG ĐĂNG NHẬP.
 * Hàm thuần: không đụng DOM, không ghi gì — để kiểm thử gọi thẳng được.
 * @param {object} M kết quả computeMetrics(), dùng lại M.live thay vì duyệt lại.
 */
function computeAlerts(M) {
  const rong = { items: [], n: 0, theoNhom: { do: [], cam: [], vang: [] } };
  if (!session || !ME) return rong;

  const items = [];
  /* M.live đã bỏ việc đã xoá và việc đã huỷ, và đã trong phạm vi phòng của mình. */
  M.live.forEach(t => {
    /* Luật phạm vi 1: chỉ việc mình là PIC. */
    if (t.pic !== ME) return;
    ALERT_RULES.forEach(r => {
      if (!r.khi(t)) return;
      /* Luật phạm vi 2: ô nào mình không sửa được thì không nhắc. */
      if (r.field && !canEditField(t, r.field)) return;
      items.push({ ma: r.ma, sev: r.sev, task: t, field: r.field, chu: r.chu(t) });
    });

    /* thieu_thong_tin: một dòng cho MỖI ô còn trống, và chỉ những ô mình sửa được.
       Với nhân viên thì vòng này luôn ra rỗng — cả 4 ô đều ngoài EMP_FIELDS. */
    hygieneMiss(t).forEach(nhan => {
      const f = HYGIENE_FIELD[nhan];
      if (!f || !canEditField(t, f)) return;
      items.push({ ma: 'thieu_thong_tin', sev: 'vang', task: t, field: f,
                   chu: `Chưa điền ${FIELD_LABEL[f] || nhan}.` });
    });
  });

  /* Ngoại lệ phạm vi: việc chưa có PIC thì không ai là PIC của nó. Báo cho người
     gán được PIC, nếu không nó nằm im mãi — đúng lúc cần chú ý nhất. */
  if (isBoss()) {
    M.live.forEach(t => {
      if (t.pic || !isOpen(t)) return;
      items.push({ ma: 'thieu_pic', sev: 'vang', task: t, field: 'pic',
                   chu: 'Việc chưa gán cho ai — chỉ bạn gán được.' });
    });
  }

  /* Gợi ý tạo việc kỳ sau. Không gắn `field` nào: đây là việc TẠO MỚI, không
     phải điền vào ô nào, nên luật canEditField không áp dụng — giống các luật
     thuần nhắc nhở như sap_den_han. */
  goiYDinhKy().forEach(g => {
    items.push({ ma: 'ky_sau', sev: 'dinh_ky', task: g.task, field: null,
                 hanSau: g.hanSau, ten: g.ten,
                 chu: `Tới kỳ ${RECUR[g.task.recur].label.toLowerCase()} kế tiếp — hạn ${viDate(g.hanSau)}.` });
  });

  /* Việc gấp lên trước; cùng mức thì việc nào trễ nhiều hơn / đến hạn sớm hơn lên trước. */
  const thuTuSev = { do: 0, cam: 1, vang: 2, dinh_ky: 3 };
  items.sort((a, b) => (thuTuSev[a.sev] - thuTuSev[b.sev])
    || (overdueDays(b.task) - overdueDays(a.task))
    || String(a.task.due || '9999').localeCompare(String(b.task.due || '9999')));

  const theoNhom = { do: [], cam: [], vang: [], dinh_ky: [] };
  items.forEach(x => theoNhom[x.sev].push(x));
  return { items, n: items.length, theoNhom };
}

/* =========================================================================
   SVG — tự vẽ, không thư viện chart
   ========================================================================= */
const PAL = ['#00702A', '#77AC82', '#A07A58', '#003767', '#A7C8AD', '#434C58'];

function svgVBars(data, o = {}) {
  const w = o.w || 420, h = o.h || 150, pad = { l: o.bare ? 4 : 26, r: o.bare ? 4 : 8, t: 10, b: o.bare ? 4 : 22 };
  const max = Math.max(1, ...data.map(d => d.value));
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const bw = iw / data.length;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="${esc(o.alt || 'biểu đồ cột')}">`;
  for (let g = 0; g <= (o.bare ? -1 : 2); g++) {
    const y = pad.t + ih - ih * g / 2;
    s += `<line x1="${pad.l}" y1="${y}" x2="${w - pad.r}" y2="${y}" stroke="#E6E9EE"/>`;
    s += `<text x="${pad.l - 4}" y="${y + 3.5}" font-size="9" fill="#868F9C" text-anchor="end">${Math.round(max * g / 2)}</text>`;
  }
  data.forEach((d, i) => {
    const bh = d.value / max * ih, x = pad.l + i * bw + bw * .18, y = pad.t + ih - bh;
    s += `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(bw * .64)}" height="${r1(Math.max(bh, d.value ? 2 : 0))}" rx="2" fill="${d.color || o.color || '#00702A'}"><title>${esc(d.label)}: ${d.value}</title></rect>`;
    if (d.value && !o.bare) s += `<text x="${r1(x + bw * .32)}" y="${r1(y - 3)}" font-size="9.5" fill="#434C58" text-anchor="middle">${d.value}</text>`;
    if (i % (o.every || 2) === 0 && !o.bare) s += `<text x="${r1(x + bw * .32)}" y="${h - 6}" font-size="9" fill="#868F9C" text-anchor="middle">${esc(d.label)}</text>`;
  });
  return s + '</svg>';
}

function svgHBars(data, o = {}) {
  const rowH = o.rowH || 22, w = o.w || 380, pad = { l: o.l || 92, r: 44 };
  const h = data.length * rowH + 6;
  const max = Math.max(1, o.max || 0, ...data.map(d => d.value));
  const iw = w - pad.l - pad.r;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="${esc(o.alt || 'biểu đồ thanh')}">`;
  if (o.ref) {
    const x = pad.l + o.ref / max * iw;
    s += `<line x1="${r1(x)}" y1="2" x2="${r1(x)}" y2="${h - 4}" stroke="#E11D48" stroke-dasharray="3 2"/>`;
  }
  data.forEach((d, i) => {
    const y = i * rowH + 4, bw = Math.max(2, d.value / max * iw);
    s += `<text x="0" y="${y + 12}" font-size="11" fill="#12161C">${esc(d.label)}</text>`;
    s += `<rect x="${pad.l}" y="${y + 3}" width="${r1(iw)}" height="12" rx="3" fill="#F0F2F5"/>`;
    s += `<rect x="${pad.l}" y="${y + 3}" width="${r1(bw)}" height="12" rx="3" fill="${d.color || '#00702A'}"><title>${esc(d.label)}: ${d.text || d.value}</title></rect>`;
    s += `<text x="${w - 2}" y="${y + 13}" font-size="10.5" fill="#434C58" text-anchor="end">${esc(d.text ?? d.value)}</text>`;
  });
  return s + '</svg>';
}

function legend(items) {
  return `<div class="glegend" style="margin-top:8px">` +
    items.map(i => `<span><i style="width:11px;height:11px;background:${i.color}"></i>${esc(i.label)}</span>`).join('') + `</div>`;
}

/* =========================================================================
   ĐƯỜNG GĂNG — longest path theo số ngày, có chống phụ thuộc vòng
   ========================================================================= */
function criticalPath(list) {
  /* Khoá đồ thị là MÃ VIỆC, không phải id: tasks.depends_on lưu mã việc (T-001),
     còn id là uuid do database sinh. Hai thứ khác nhau — xem nợ kỹ thuật ở README. */
  const map = new Map(list.map(t => [t.code, t]));
  const durOf = t => (t.start && t.due) ? Math.max(1, diffD(t.start, t.due) + 1) : 1;
  const memo = new Map(), visiting = new Set();
  let cyc = false;
  function best(id) {                       // độ dài chuỗi dài nhất kết thúc tại id
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) { cyc = true; return { len: 0, path: [] }; }  // chặn vòng lặp
    visiting.add(id);
    const t = map.get(id);
    let b = { len: 0, path: [] };
    (t.dep || []).forEach(d => {
      if (!map.has(d)) return;
      const r = best(d);
      if (r.len > b.len) b = r;
    });
    visiting.delete(id);
    const res = { len: b.len + durOf(t), path: [...b.path, id] };
    memo.set(id, res);
    return res;
  }
  // Chỉ xét chuỗi có từ 2 mắt xích: một việc dài đơn lẻ không phải "đường găng" theo nghĩa điều hành.
  let top = { len: 0, path: [] };
  list.forEach(t => {
    if (!(t.dep || []).some(d => map.has(d))) return;   // bỏ nút không có việc đứng trước
    const r = best(t.code);
    if (r.len > top.len) top = r;
  });
  if (cyc) log('Phát hiện phụ thuộc vòng — đã bỏ qua nhánh gây vòng khi tính đường găng.', 'warn');
  return new Set(top.len > 0 && top.path.length > 1 ? top.path : []);
}


/* =========================================================================
   THÀNH PHẦN DÙNG CHUNG — icon, avatar, chip, hàng việc
   ========================================================================= */
let ME = null;                         // id người đang đăng nhập; null = chưa đăng nhập
let session = null;                    // { personId, perm, dept, block, at }
const svgI = (p, sw) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw || 1.9}" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const IC = {
  clock:  svgI('<circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3 1.8"/>'),
  repeat: svgI('<path d="M4 11a8 8 0 0113.7-5.6"/><path d="M18 3v5h-5"/><path d="M20 13a8 8 0 01-13.7 5.6"/><path d="M6 21v-5h5"/>'),
  check:  svgI('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 2.6),
  plus:   svgI('<path d="M12 5v14M5 12h14"/>', 2.3),
  flag:   svgI('<path d="M5 21V4"/><path d="M5 4h12l-2.6 4L17 12H5"/>'),
  user:   svgI('<circle cx="12" cy="8" r="3.4"/><path d="M5 20c0-3.5 3.1-5.8 7-5.8s7 2.3 7 5.8"/>'),
  users:  svgI('<circle cx="9" cy="8.4" r="3.1"/><path d="M3 19.5c0-3.2 2.7-5.3 6-5.3s6 2.1 6 5.3"/><path d="M16.2 5.7a3.1 3.1 0 010 5.6"/><path d="M17.6 14.6c2.1.6 3.4 2.3 3.4 4.4"/>'),
  tag:    svgI('<path d="M3 12.5V5a2 2 0 012-2h7.5L21 11.5 12.5 20 3 12.5z"/><circle cx="7.5" cy="7.5" r="1.3"/>'),
  cal:    svgI('<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>'),
  target: svgI('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.6"/>'),
  build:  svgI('<rect x="4" y="3" width="10" height="18" rx="1.8"/><path d="M14 9h6v12h-6"/><path d="M7.5 7h3M7.5 11h3M7.5 15h3"/>'),
  circle: svgI('<circle cx="12" cy="12" r="8.6" stroke-dasharray="3 3"/>'),
  gauge:  svgI('<path d="M4 18a8 8 0 1116 0"/><path d="M12 18l4-5"/>'),
  link:   svgI('<path d="M9 15l6-6"/><path d="M11 6.5l1.6-1.6a4.3 4.3 0 016 6L17 12.5"/><path d="M13 17.5l-1.6 1.6a4.3 4.3 0 01-6-6L7 11.5"/>')
};
const AV_COLORS = ['#2563EB', '#16A34A', '#7C3AED', '#D97706', '#0891B2', '#DB2777', '#4F46E5', '#059669'];
const KB_COLOR = { backlog: '#94A3B8', todo: '#2563EB', in_progress: '#D97706', review: '#7C3AED', done: '#16A34A' };
const avColor = id => AV_COLORS[(String(id).split('').reduce((a, c) => a + c.charCodeAt(0), 0)) % AV_COLORS.length];
function avHtml(id, cls) {
  const p = personOf(id);
  if (!p) return `<span class="av ${cls || ''}" style="background:#C3CAD4" title="Chưa gán">?</span>`;
  return `<span class="av ${cls || ''}" style="background:${avColor(p.id)}" title="${esc(p.name)} · ${esc(p.role)}">${esc(initials(p.name))}</span>`;
}
function whoHtml(id) {
  const p = personOf(id);
  if (!p) return `<span class="who none">${avHtml(null)}Chưa gán</span>`;
  return `<span class="who" title="${esc(p.role)} · Tổ ${esc(p.team)}">${avHtml(p.id)}${esc(p.name)}</span>`;
}
const TYPE_TAG = { chien_luoc: 'v', van_hanh: '', phat_sinh: 'a', ho_tro: '' };
const typeTag = t => `<span class="tag ${TYPE_TAG[t.type]}">${esc(WORK_TYPE[t.type])}</span>`;
const stBadge = t => `<span class="bdg st-${t.status}">${esc(STATUS[t.status].label)}</span>`;
const eisBadge = t => { const q = eisOf(t); return `<span class="bdg ${q}" title="${esc(EIS[q].note)}">${q.toUpperCase()}</span>`; };

function dueHtml(t) {
  const ico = `<span style="width:12px;height:12px;display:block">${IC.clock}</span>`;
  if (!t.due) return `<span class="due miss" title="Thiếu hạn — việc này không vào được chỉ số nào">${ico}thiếu hạn</span>`;
  const od = overdueDays(t);
  if (od > 0) return `<span class="due late" title="Hạn ${viDate(t.due)}">${ico}trễ ${od}n</span>`;
  if (isOpen(t)) {
    const left = diffD(TODAY, t.due);
    if (left === 0) return `<span class="due soon">${ico}Hôm nay</span>`;
    if (left <= 3) return `<span class="due soon">${ico}${left}n</span>`;
    return `<span class="due">${ico}${left}n</span>`;
  }
  const sl = slipDays(t);
  if (sl !== null && sl > 0) return `<span class="due late" title="Hạn gốc ${viDate(t.baseDue)}">${ico}+${sl}n so hạn gốc</span>`;
  return `<span class="due">${ico}${viDateShort(t.due)}</span>`;
}
function progHtml(t) {
  const c = isOverdue(t) ? ' r' : isDone(t) ? ' g' : t.status === 'in_progress' ? '' : '';
  return `<div class="row" style="gap:7px;flex-wrap:nowrap"><div class="prog${c}" style="flex:1"><i style="width:${t.progress || 0}%"></i></div><span class="mono" style="width:30px;text-align:right">${t.progress || 0}%</span></div>`;
}

/* =========================================================================
   NHẬT KÝ HOẠT ĐỘNG — seed + ghi nhận thao tác trong phiên
   ========================================================================= */
let activity = [];
function pushActivity(who, verb, taskId, extra) {
  activity.unshift({ who, verb, what: taskId, extra, at: new Date() });
  if (activity.length > 40) activity.pop();
}
function agoVi(d) {
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return 'vừa xong';
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
  return `${Math.floor(s / 86400)} ngày trước`;
}
function renderActivity() {
  const el = $('#activity');
  if (!activity.length) { el.innerHTML = '<div class="empty" style="margin:12px">Chưa có hoạt động nào.</div>'; return; }
  el.innerHTML = activity.slice(0, 6).map(a => {
    const p = personOf(a.who), t = taskOfCode(a.what);
    return `<div class="act">${avHtml(a.who)}
      <span class="c"><b>${esc(p ? p.name.split(' ').slice(-2).join(' ') : '—')}</b> ${esc(a.verb)}
        <em>${esc(t ? t.title : a.what)}</em>${a.extra ? ` · ${esc(a.extra)}` : ''}
        <small>${esc(agoVi(a.at))}</small></span></div>`;
  }).join('');
}
/* =========================================================================
   1. TỔNG QUAN — chỉ thống kê đếm đơn giản, không chỉ số phân tích
   ========================================================================= */

/** Ảnh chụp số liệu tại một mốc ngày (đếm thuần, không công thức) */
/* Bộ lọc PIC của RIÊNG màn Tổng quan. '' = cả phòng (mặc định, y như trước khi
   có ô này), '_none' = việc chưa gán ai, còn lại là id một người.
   Cố ý KHÔNG đụng vào computeMetrics(): hàm đó còn nuôi đường găng ở Gantt, tồn
   giờ ở Bảng việc và tiến độ ở màn Kế hoạch. Lọc ở đó là ba màn kia đổi theo mà
   không ai yêu cầu. Ở đây chỉ lọc tại chỗ dùng. */
let dashPic = '';
const dashKeep = t => !dashPic || (dashPic === '_none' ? !t.pic : t.pic === dashPic);

function snapshot(end) {
  const live = liveTasks().filter(dashKeep)
    .filter(t => t.status !== 'cancelled' && t.createdAt && t.createdAt <= end);
  const doneBy = t => t.done && t.done <= end;
  return {
    total:   live.length,
    done:    live.filter(doneBy).length,
    doing:   live.filter(t => !doneBy(t) && t.started && t.started <= end).length,
    overdue: live.filter(t => !doneBy(t) && t.due && t.due < end).length
  };
}
/** Chuỗi 14 ngày gần nhất của một chỉ tiêu đếm, dùng cho sparkline */
function trail(key, n) {
  return Array.from({ length: n || 14 }, (_, i) => ({ label: '', value: snapshot(D(i - (n || 14) + 1))[key] }));
}
const endOfPrevMonth = () => { const d = todayDate; return fmt(new Date(d.getFullYear(), d.getMonth(), 0)); };

/* ---------- SVG: cột nhỏ, donut, biểu đồ kết hợp ---------- */
function svgMini(vals, color) {
  const w = 72, h = 30, n = vals.length, bw = w / n, max = Math.max(1, ...vals);
  let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">`;
  vals.forEach((v, i) => {
    const bh = Math.max(2, v / max * (h - 4));
    s += `<rect x="${r1(i * bw + bw * .22)}" y="${r1(h - bh)}" width="${r1(bw * .56)}" height="${r1(bh)}" rx="1.2" fill="${color}"/>`;
  });
  return s + '</svg>';
}
function svgDonut(segs, total) {
  const R = 52, SW = 21, C = 2 * Math.PI * R;
  const sum0 = segs.reduce((a, b) => a + b.value, 0) || 1;
  let off = 0, s = `<svg viewBox="0 0 140 140" width="150" height="150" role="img" aria-label="việc theo trạng thái">`;
  s += `<circle cx="70" cy="70" r="${R}" fill="none" stroke="var(--slate-soft)" stroke-width="${SW}"/>`;
  segs.forEach(g => {
    const len = C * (g.value / sum0);
    if (len > 0) s += `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${g.color}" stroke-width="${SW}"
      stroke-dasharray="${r1(len)} ${r1(C - len)}" stroke-dashoffset="${r1(-off)}"
      transform="rotate(-90 70 70)"><title>${esc(g.label)}: ${g.value}</title></circle>`;
    off += len;
  });
  s += `<text x="70" y="68" text-anchor="middle" font-size="27" font-weight="700" fill="#12161C" letter-spacing="-1">${total}</text>`;
  s += `<text x="70" y="86" text-anchor="middle" font-size="11" fill="#868F9C">việc</text>`;
  return s + '</svg>';
}
/** Cột = việc tạo mới, đường = việc hoàn thành */
function svgCombo(rows) {
  const w = 620, h = 200, pad = { l: 26, r: 10, t: 12, b: 26 };
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b, bw = iw / rows.length;
  const max = Math.max(2, ...rows.map(r => Math.max(r.created, r.completed)));
  const step = Math.ceil(max / 4) || 1, top = step * 4;
  const Y = v => pad.t + ih - v / top * ih;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="việc tạo mới và hoàn thành theo ngày">`;
  for (let g = 0; g <= 4; g++) {
    const y = Y(step * g);
    s += `<line x1="${pad.l}" y1="${r1(y)}" x2="${w - pad.r}" y2="${r1(y)}" stroke="#EDEFF3"/>`;
    s += `<text x="${pad.l - 6}" y="${r1(y + 3.5)}" font-size="9.5" fill="#AEB6C2" text-anchor="end">${step * g}</text>`;
  }
  rows.forEach((r, i) => {
    const x = pad.l + i * bw, bh = Math.max(r.created ? 2 : 0, pad.t + ih - Y(r.created));
    s += `<rect x="${r1(x + bw * .22)}" y="${r1(pad.t + ih - bh)}" width="${r1(bw * .56)}" height="${r1(bh)}" rx="2" fill="#DEE3EA">
      <title>${esc(r.label)} · tạo mới ${r.created}, hoàn thành ${r.completed}</title></rect>`;
  });
  const pts = rows.map((r, i) => `${r1(pad.l + i * bw + bw / 2)},${r1(Y(r.completed))}`).join(' ');
  s += `<polyline points="${pts}" fill="none" stroke="#00702A" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  rows.forEach((r, i) => {
    if (!r.completed) return;
    s += `<circle cx="${r1(pad.l + i * bw + bw / 2)}" cy="${r1(Y(r.completed))}" r="2.6" fill="#00702A"><title>${esc(r.label)}: hoàn thành ${r.completed}</title></circle>`;
  });
  rows.forEach((r, i) => {
    if (i % Math.ceil(rows.length / 6) !== 0) return;
    s += `<text x="${r1(pad.l + i * bw + bw / 2)}" y="${h - 7}" font-size="9.5" fill="#868F9C" text-anchor="middle">${esc(r.label)}</text>`;
  });
  return s + '</svg>';
}

/* ---------- thẻ thống kê ---------- */
const STAT_IC = {
  total: svgI('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>', 2),
  done:  svgI('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 2.6),
  doing: svgI('<path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4.5V11h-6"/>', 2),
  late:  svgI('<path d="M6 6l12 12M18 6L6 18"/>', 2.4)
};
function statCard(o) {
  const up = o.delta > 0, flat = o.delta === 0 || o.delta === null;
  const good = flat ? 'neu' : (o.goodUp ? (up ? 'up' : 'down') : (up ? 'down' : 'up'));
  return `<div class="stat">
    <div class="s-h"><span class="s-lab">${esc(o.lab)}</span>
      <span class="s-ic ${o.tone}">${o.icon}</span></div>
    <div class="s-body">
      <div>
        <div class="s-val">${o.val}</div>
        <div class="s-delta ${good}">
          ${flat ? '<span class="ar">–</span>' : `<span class="ar">${up ? '↑' : '↓'}</span>${Math.abs(o.delta)}%`}
          <span class="s-vs">so với tháng trước</span>
        </div>
      </div>
      <div class="s-mini">${o.mini}</div>
    </div></div>`;
}

function renderDash(M) {
  /* Người đang được lọc có thể biến mất giữa chừng: bị xoá, đổi phòng, hoặc vừa
     đăng nhập bằng tài khoản khác. Trả về cả phòng, đừng để màn hình hiện 0 việc
     mà không nói vì sao. */
  if (dashPic && dashPic !== '_none' && !myPeople().some(p => p.id === dashPic)) dashPic = '';
  const dsel = $('#dPic');
  if (dsel && dsel.value !== dashPic) dsel.value = dashPic;
  const dnote = $('#dPicNote');
  if (dnote) {
    const ai = dashPic === '_none' ? 'việc chưa gán ai'
             : dashPic ? (personOf(dashPic) || {}).name : '';
    /* Bốn thẻ số ở trên ghi "Tổng số việc", "Trễ hạn"... mà không ghi "của ai".
       Lọc rồi thì phải nói rõ, nếu không người đọc tưởng đó là số của cả phòng. */
    dnote.textContent = ai ? `Mọi số liệu dưới đây chỉ tính ${ai}.` : '';
  }

  const now = snapshot(TODAY), prev = snapshot(endOfPrevMonth());
  const delta = (a, b) => b ? Math.round((a - b) / b * 100) : (a ? 100 : 0);

  /* ---- 4 thẻ thống kê ---- */
  $('#stats').innerHTML = [
    statCard({ lab: 'Tổng số việc', val: now.total, delta: delta(now.total, prev.total), goodUp: true,
               tone: 'slate', icon: STAT_IC.total, mini: svgMini(trail('total').map(x => x.value), '#DEE3EA') }),
    statCard({ lab: 'Đã hoàn thành', val: now.done, delta: delta(now.done, prev.done), goodUp: true,
               tone: 'green', icon: STAT_IC.done, mini: svgMini(trail('done').map(x => x.value), '#C5E7D2') }),
    statCard({ lab: 'Đang làm', val: now.doing, delta: delta(now.doing, prev.doing), goodUp: true,
               tone: 'amber', icon: STAT_IC.doing, mini: svgMini(trail('doing').map(x => x.value), '#F7DDB7') }),
    statCard({ lab: 'Trễ hạn', val: now.overdue, delta: delta(now.overdue, prev.overdue), goodUp: false,
               tone: 'rose', icon: STAT_IC.late, mini: svgMini(trail('overdue').map(x => x.value), '#F6C6D3') })
  ].join('');

  /* ---- Hoạt động công việc (cột = tạo mới, đường = hoàn thành) ---- */
  const mode = ($('#actRange') || {}).value || 'd30';
  /* M.live/M.open là của CẢ phòng và còn được màn Kế hoạch dùng — lọc tại chỗ,
     không sửa M, nếu không màn kia đổi theo. */
  const live = M.live.filter(dashKeep);
  let rows;
  if (mode === 'w12') {
    const w0 = weekStart(TODAY);
    rows = Array.from({ length: 12 }, (_, i) => {
      const ws = addD(w0, (i - 11) * 7), we = addD(ws, 6);
      return { label: viDateShort(ws),
        created:   live.filter(t => t.createdAt && t.createdAt >= ws && t.createdAt <= we).length,
        completed: live.filter(t => t.done && t.done >= ws && t.done <= we).length };
    });
  } else {
    rows = Array.from({ length: 30 }, (_, i) => {
      const d = D(i - 29);
      return { label: viDateShort(d),
        created:   live.filter(t => t.createdAt === d).length,
        completed: live.filter(t => t.done === d).length };
    });
  }
  const totCreated = sum(rows.map(r => r.created)), totDone = sum(rows.map(r => r.completed));
  $('#chActivity').innerHTML = svgCombo(rows);
  $('#actSum').innerHTML = `<span class="lg"><i style="background:#00702A"></i>Hoàn thành <b>${totDone}</b></span>
    <span class="lg"><i style="background:#DEE3EA"></i>Tạo mới <b>${totCreated}</b></span>`;

  /* ---- Việc theo trạng thái ---- */
  const segs = Object.keys(STATUS).filter(k => k !== 'cancelled')
    .map(k => ({ key: k, label: STATUS[k].label, value: live.filter(t => t.status === k).length, color: KB_COLOR[k] || '#E11D48' }))
    .filter(g => g.value > 0);
  const totSeg = sum(segs.map(g => g.value));
  $('#chStatus').innerHTML = `<div class="donutwrap">${svgDonut(segs, totSeg)}
    <div class="dlegend">${segs.map(g => `<div class="dl" data-stfilter="${g.key}">
      <span class="d" style="background:${g.color}"></span><span class="n">${esc(g.label)}</span>
      <b>${g.value}</b><span class="p">${pct(g.value, totSeg)}%</span></div>`).join('')}</div></div>`;

  /* ---- Công việc thực hiện ---- */
  const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const all = M.open.filter(dashKeep).filter(t => t.due).sort((a, b) => a.due.localeCompare(b.due));
  const up = all.slice(0, 8);
  $('#upN').textContent = all.length;
  $('#upcoming').innerHTML = up.map(t => {
    const od = overdueDays(t);
    const who = personOf(t.pic);
    return `<div class="up" data-open="${t.id}">
      <span class="up-d"><b>${viDateShort(t.due)}</b><small>${DOW[parseD(t.due).getDay()]}</small></span>
      <span class="up-dot" style="background:${od > 0 ? 'var(--rose)' : KB_COLOR[t.status] || '#94A3B8'}"></span>
      <span class="up-c"><b>${esc(t.title)}</b><small>${esc(objOf(t.obj) ? objOf(t.obj).name : 'Chưa gắn kế hoạch')}</small></span>
      <span class="up-w">${avHtml(t.pic)}<span>${esc(who ? who.name : 'Chưa gán')}</span></span>
    </div>`;
  }).join('') || '<div class="empty" style="margin:12px">Không có việc nào đang mở.</div>';

  renderActivity();
}

/* =========================================================================
   2. BẢNG VIỆC
   ========================================================================= */
const COLS = [
  { k: 'code',  t: 'Mã',        w: '78px' },
  { k: 'title', t: 'Tên công việc' },
  { k: 'pic',   t: 'PIC',       w: '150px' },
  { k: 'obj',   t: 'Nội dung KH',  w: '150px' },
  { k: 'eis',   t: 'Ưu tiên',   w: '70px' },
  { k: 'status',t: 'Trạng thái',w: '96px' },
  { k: 'due',   t: 'Hạn',       w: '140px' },
  { k: 'progress', t: 'Tiến độ', w: '110px' },
  { k: 'est',   t: 'Giờ (ƯL/TT)', w: '86px' }
];
function sortVal(t, k) {
  if (k === 'pic') return personOf(t.pic) ? personOf(t.pic).name : 'zzz';
  if (k === 'obj') return objOf(t.obj) ? objOf(t.obj).name : 'zzz';
  if (k === 'eis') return eisOf(t);
  if (k === 'due') return t.due || '9999';
  if (k === 'est') return t.est ?? -1;
  return t[k] ?? '';
}
function filteredTasks() {
  const q = $('#fQ').value.trim().toLowerCase();
  const fp = $('#fPic').value, fs = $('#fStatus').value, fo = $('#fObj').value;
  const onlyLate = $('#fLate').checked, hideClosed = $('#fOpen').checked;
  return liveTasks()
    .filter(t => !q || (t.title + ' ' + t.code).toLowerCase().includes(q))
    .filter(t => !fp || (fp === '_none' ? !t.pic : t.pic === fp))
    .filter(t => !fs || t.status === fs)
    .filter(t => !fo || (fo === '_none' ? !t.obj : t.obj === fo))
    .filter(t => !onlyLate || isOverdue(t))
    .filter(t => !hideClosed || isOpen(t))
    .sort((a, b) => { const x = sortVal(a, sortKey), y = sortVal(b, sortKey); return (x > y ? 1 : x < y ? -1 : 0) * sortDir; });
}
function renderTable() {
  const list = filteredTasks();
  const grp = $('#fGroup').value;
  $('#tblCount').textContent = `${list.length} việc`;
  let head = '<thead><tr>' + COLS.map(c =>
    `<th data-sort="${c.k}" ${c.w ? `style="width:${c.w}"` : ''}>${esc(c.t)}${sortKey === c.k ? ` <span class="ar">${sortDir > 0 ? '▲' : '▼'}</span>` : ''}</th>`).join('') + '</tr></thead>';
  const rowHtml = t => `<tr data-open="${t.id}" class="${isOpen(t) ? '' : 'dim'}" style="cursor:pointer">
    <td class="mono">${esc(t.code)}</td>
    <td><b>${esc(t.title)}</b>${t.dep && t.dep.length ? `<div style="font-size:11px;color:var(--muted)">⟵ phụ thuộc ${esc(t.dep.map(depLabel).join(', '))}</div>` : ''}${t.blockedReason ? `<div style="font-size:11px;color:#8a1538">🚫 ${esc(t.blockedReason)}</div>` : ''}${hygieneMiss(t).length ? `<div style="font-size:11px;color:#92400E">⚠ thiếu ${esc(hygieneMiss(t).join(', '))}</div>` : ''}</td>
    <td>${whoHtml(t.pic)}</td>
    <td style="font-size:12px">${objOf(t.obj) ? esc(objOf(t.obj).name) : '<span class="muted">— chưa gắn</span>'}</td>
    <td>${eisBadge(t)}</td>
    <td>${stBadge(t)}</td>
    <td style="font-size:12px">${dueHtml(t)}</td>
    <td>${progHtml(t)}</td>
    <td class="num mono">${t.est ?? '—'}${t.act != null ? ` / ${t.act}` : ''}</td></tr>`;

  let body = '';
  if (!grp) body = list.map(rowHtml).join('');
  else {
    const keyOf = t => grp === 'pic' ? (personOf(t.pic) ? personOf(t.pic).name : 'Chưa gán PIC')
                     : grp === 'obj' ? (objOf(t.obj) ? objOf(t.obj).name : 'Chưa gắn kế hoạch')
                     : STATUS[t.status].label;
    const groups = {};
    list.forEach(t => (groups[keyOf(t)] = groups[keyOf(t)] || []).push(t));
    Object.keys(groups).sort().forEach(k => {
      body += `<tr class="grp"><td colspan="${COLS.length}">${esc(k)} — ${groups[k].length} việc${grp === 'pic' ? ` · tồn ${r1(sum(groups[k].filter(isOpen).map(t => remainHours(t) ?? 0)))}h` : ''}</td></tr>`;
      body += groups[k].map(rowHtml).join('');
    });
  }
  if (!list.length) body = `<tr><td colspan="${COLS.length}"><div class="empty">Không có việc nào khớp bộ lọc.</div></td></tr>`;
  $('#tblTasks').innerHTML = head + '<tbody>' + body + '</tbody>';
}

/* =========================================================================
   3. KANBAN — kéo thẻ đổi trạng thái (có hộp xác nhận)
   ========================================================================= */
function renderKanban() {
  const fp = $('#kPic').value;
  const all = liveTasks().filter(t => t.status !== 'cancelled');
  const live = all.filter(t => !fp || (fp === '_none' ? !t.pic : t.pic === fp));
  $('#kCount').textContent = fp
    ? `${live.length}/${all.length} việc`
    : `${all.length} việc`;
  $('#kb').innerHTML = KB_COLS.map(col => {
    const list = live.filter(t => t.status === col || (col === 'in_progress' && t.status === 'blocked'))
                     .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    return `<div class="kbcol" data-col="${col}">
      <div class="h"><span class="dotc" style="background:${KB_COLOR[col]}"></span>${esc(STATUS[col].kb)}<span class="n">${list.length}</span></div>
      <div class="b" data-drop="${col}">${list.map(t => `
        <div class="kcard p${eisOf(t)}${canMoveStatus(t) ? '' : ' nodrag'}" draggable="${canMoveStatus(t)}" data-id="${t.id}" data-open="${t.id}">
          <div class="t">${esc(t.title)}</div>
          <div class="m">${whoHtml(t.pic)}</div>
          <div class="m" style="margin-top:4px">
            ${t.status === 'blocked' ? '<span class="bdg st-blocked">🚫 Bị chặn</span>' : ''}
            <span class="bdg ${eisOf(t)}">${eisOf(t).toUpperCase()}</span>
            <span>${dueHtml(t)}</span>
            ${t.est != null ? `<span class="muted">${t.est}h</span>` : '<span style="color:#92400E">⚠ thiếu giờ</span>'}
          </div>
          ${t.progress ? `<div style="margin-top:5px">${progHtml(t)}</div>` : ''}
        </div>`).join('') || '<div class="empty" style="padding:14px;font-size:12px">Trống</div>'}</div></div>`;
  }).join('');
  wireKanbanDnd();
}
/* Kanban vẫn được kéo thẻ để đổi TRẠNG THÁI (chỉ trạng thái, không sửa nội dung việc). */
function wireKanbanDnd() {
  let dragId = null;
  $$('#kb .kcard').forEach(el => {
    el.addEventListener('dragstart', e => { dragId = el.dataset.id; el.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
    el.addEventListener('dragend', () => { el.classList.remove('drag'); $$('.kbcol').forEach(c => c.classList.remove('over')); });
  });
  $$('#kb [data-drop]').forEach(zone => {
    const col = zone.closest('.kbcol');
    zone.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('over'); });
    zone.addEventListener('dragleave', () => col.classList.remove('over'));
    zone.addEventListener('drop', e => {
      e.preventDefault(); col.classList.remove('over');
      const id = dragId || e.dataTransfer.getData('text/plain');
      askMoveStatus(id, zone.dataset.drop);   // hỏi trước, chỉ ghi khi người dùng bấm "Chấp nhận"
    });
  });
}

/* =========================================================================
   HỘP XÁC NHẬN ĐỔI TRẠNG THÁI
   Thả thẻ trên Kanban không ghi ngay: dựng thẻ thông báo nêu rõ việc nào,
   từ trạng thái nào sang trạng thái nào, và hệ quả kèm theo. Chỉ "Chấp nhận"
   mới gọi moveStatus(). Dùng hộp tự dựng, KHÔNG dùng confirm() của trình duyệt.
   ========================================================================= */
let cfmAccept = null;      // việc sẽ chạy khi bấm Chấp nhận

/** Các hệ quả kèm theo của một lần đổi trạng thái — để người dùng biết mình đang đồng ý cái gì. */
function statusNotes(t, to) {
  const from = t.status, out = [];
  if (to === 'in_progress' && !t.started) out.push(['', `Ghi nhận hôm nay (${viDate(TODAY)}) là ngày bắt tay làm.`]);
  if (to === 'done') out.push(['', `Ghi nhận hoàn thành hôm nay (${viDate(TODAY)}) và đẩy tiến độ lên 100%.`]);
  if (from === 'done' && to !== 'done') out.push(['warn', 'Mở lại một việc đã xong — lần này được tính vào tỷ lệ làm lại (E2).']);
  if (to !== 'blocked' && from === 'blocked') out.push(['', 'Xoá lý do bị chặn đang ghi trên việc này.']);
  if (WIP_ST.includes(to) && t.pic) {
    const p = personOf(t.pic);
    const n = liveTasks().filter(x => x.pic === t.pic && (x.id === t.id ? true : isWip(x))).length;
    if (p && n > p.wip) out.push(['warn', `${p.name} sẽ ôm ${n}/${p.wip} việc — vượt giới hạn WIP.`]);
  }
  return out;
}

/** Mở thẻ xác nhận cho một lần đổi trạng thái. */
function askMoveStatus(id, to) {
  const t = taskOf(id);
  if (!t || t.status === to || !STATUS[to]) return;
  const from = t.status;
  const stChip = (k, cls) => `<span class="cfm-st ${cls}"><i style="background:${KB_COLOR[k] || '#E11D48'}"></i>${esc(STATUS[k].label)}</span>`;
  const notes = statusNotes(t, to);

  $('#cfmSub').textContent = `${t.code} · ${personOf(t.pic) ? personOf(t.pic).name : 'chưa gán PIC'}`;
  $('#cfmBody').innerHTML = `
    <div class="cfm-task">
      ${avHtml(t.pic)}
      <span class="tx">
        <b>${esc(t.title)}</b>
        <small>${esc(t.code)} · ${esc(objOf(t.obj) ? objOf(t.obj).name : 'chưa gắn kế hoạch')}</small>
      </span>
    </div>
    <div class="cfm-flow">
      ${stChip(from, 'from')}
      <svg class="cfm-arrow" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>
      ${stChip(to, 'to')}
    </div>
    ${notes.length ? `<ul class="cfm-notes">${notes.map(([c, s]) => `<li class="${c}">${esc(s)}</li>`).join('')}</ul>` : ''}`;

  cfmAccept = () => moveStatus(t.id, to);   // không ép: chốt chặn canMoveStatus() vẫn có hiệu lực
  $('#cfm').classList.add('on');
  setTimeout(() => $('#cfmYes').focus(), 10);
}

function closeCfm() {
  cfmAccept = null;
  $('#cfm').classList.remove('on');
  $('#cfmBody').innerHTML = '';
}
function acceptCfm() {
  const fn = cfmAccept;
  closeCfm();
  if (fn) fn();
}
/* Khi saveModal() tự gọi moveStatus(), nó bật cờ này để moveStatus đừng gửi DB
   riêng một lần nữa — cả biểu mẫu chỉ đi một chuyến lên database. */
let syncHold = false;

async function moveStatus(id, to, force) {
  const t = taskOf(id);
  if (!t || t.status === to) return;
  /* force chỉ dùng khi lệnh đến từ saveModal — nơi đã kiểm quyền rồi. */
  if (!force) {
    if (!editView() && view !== 'kanban') { toast('Đổi trạng thái ở tab Bảng việc hoặc kéo thẻ trên Kanban.', 'warn'); return; }
    if (!canMoveStatus(t)) { toast(whyNoEdit(t), 'err'); return; }
  }
  const before = taskToRow(t);              // chụp trước khi sửa, để biết đúng cột nào đã đổi
  const from = t.status;
  t.status = to;
  if (to === 'in_progress' && !t.started) t.started = TODAY;
  if (to === 'done') { t.done = TODAY; t.progress = 100; if (!t.started) t.started = TODAY; }
  if (from === 'done' && to !== 'done') { t.done = null; t.reopen = (t.reopen || 0) + 1; if (t.progress === 100) t.progress = 80; toast(`Mở lại "${t.title}" — đã tính vào tỷ lệ làm lại (E2).`, 'warn'); }
  if (to !== 'blocked') { t.blockedReason = null; t.blockedSince = null; }
  // chặn mềm giới hạn WIP: cảnh báo, không khoá
  if (WIP_ST.includes(to) && t.pic) {
    const p = personOf(t.pic);
    const n = liveTasks().filter(x => x.pic === t.pic && isWip(x)).length;
    if (p && n > p.wip) toast(`⚠ ${p.name} đang ôm ${n}/${p.wip} việc — vượt giới hạn WIP.`, 'warn');
  }
  log(`${t.code}: ${STATUS[from].label} → ${STATUS[to].label}`, 'ok');

  if (syncHold) return;                     // saveModal sẽ gửi một lần cho cả biểu mẫu
  try {
    await syncTask(t, false, diffRow(before, taskToRow(t)));
  } catch (err) {
    await writeFailed(`Đổi trạng thái ${t.code}`, err);
    return;
  }
  pushActivity(ME, 'chuyển sang ' + STATUS[to].label, t.code);
  renderAll();
}

/* =========================================================================
   4. GANTT — baseline + phụ thuộc + đường găng + kéo dời lịch
   ========================================================================= */
const PPD = { day: 26, week: 8, month: 3 };
function ganttTasks() {
  const fo = $('#gObj').value, fp = $('#gPic').value;
  return liveTasks().filter(t => t.start && t.due)
    .filter(t => !fo || (fo === '_none' ? !t.obj : t.obj === fo))
    .filter(t => !fp || (fp === '_none' ? !t.pic : t.pic === fp))
    .sort((a, b) => (a.start || '').localeCompare(b.start || '') || a.order - b.order);
}
function renderGantt() {
  const list = ganttTasks();
  const box = $('#gwrap');
  if (!list.length) { box.innerHTML = '<div class="empty" style="margin:14px">Không có việc nào có đủ ngày bắt đầu và hạn để vẽ.</div>'; return; }

  const zoom = $('#gZoom').value, ppd = PPD[zoom];
  const showBase = $('#gBase').checked, showDep = $('#gDep').checked, showCrit = $('#gCrit').checked;
  const allD = list.flatMap(t => [t.start, t.due, t.baseDue, t.done]).filter(Boolean).concat([TODAY]);
  const min = addD(weekStart(allD.reduce((a, b) => a < b ? a : b)), -7);
  const max = addD(allD.reduce((a, b) => a > b ? a : b), 7);
  const days = diffD(min, max) + 1, W = days * ppd, RH = 44;
  const X = d => diffD(min, d) * ppd;
  const crit = showCrit ? criticalPath(list) : new Set();

  /* vạch thời gian */
  let ticks = '';
  if (zoom === 'month') {
    let d = min;
    while (d <= max) {
      const dt = parseD(d);
      if (dt.getDate() === 1 || d === min) {
        ticks += `<div style="position:absolute;left:${r1(X(d))}px;top:0;height:100%;border-left:1px solid #E6E9EE;padding-left:4px;font-size:11px;color:#434C58;font-weight:600;white-space:nowrap">T${dt.getMonth() + 1}/${String(dt.getFullYear()).slice(2)}</div>`;
      }
      d = addD(d, 1);
    }
  } else {
    const step = zoom === 'day' ? 1 : 7;
    for (let i = 0; i < days; i += step) {
      const d = addD(min, i), dt = parseD(d), wk = (dt.getDay() === 0 || dt.getDay() === 6);
      ticks += `<div style="position:absolute;left:${r1(X(d))}px;top:0;height:100%;border-left:1px solid ${wk && zoom === 'day' ? '#EEE2D2' : '#EDEFF3'};padding-left:3px;font-size:10px;color:#868F9C;white-space:nowrap">${zoom === 'day' ? dt.getDate() : viDateShort(d)}</div>`;
    }
  }

  /* mũi tên phụ thuộc */
  let arrows = '';
  if (showDep) {
    const idx = new Map(list.map((t, i) => [t.code, i]));   // depends_on lưu mã việc
    list.forEach((t, i) => (t.dep || []).forEach(dp => {
      if (!idx.has(dp)) return;
      const j = idx.get(dp), from = list[j];
      const x1 = X(from.due) + ppd, y1 = j * RH + 19, x2 = X(t.start), y2 = i * RH + 19;
      const mx = Math.max(x1 + 7, x2 - 7);
      arrows += `<polyline points="${r1(x1)},${r1(y1)} ${r1(mx)},${r1(y1)} ${r1(mx)},${r1(y2)} ${r1(x2)},${r1(y2)}" fill="none" stroke="#AEB6C2" stroke-width="1.3"/>
        <polygon points="${r1(x2)},${r1(y2)} ${r1(x2 - 5)},${r1(y2 - 3.5)} ${r1(x2 - 5)},${r1(y2 + 3.5)}" fill="#AEB6C2"/>`;
    }));
  }

  const left = list.map(t => `<div class="gcell-l grow" style="height:${RH}px" data-open="${t.id}" role="button" tabindex="0" title="${esc(t.title)}">
      ${avHtml(t.pic)}
      <span style="overflow:hidden;text-overflow:ellipsis">${crit.has(t.code) ? '<b style="color:#E11D48" title="Nằm trên đường găng">◆</b> ' : ''}${esc(t.title)}</span>
    </div>`).join('');

  const bars = list.map((t, i) => {
    const endA = isDone(t) && t.done ? (t.done > t.due ? t.done : t.due) : t.due;
    const x = X(t.start), w = Math.max(ppd, (diffD(t.start, endA) + 1) * ppd);
    const bx = t.baseDue ? X(t.start) : 0, bw = t.baseDue ? Math.max(ppd, (diffD(t.start, t.baseDue) + 1) * ppd) : 0;
    const moved = t.baseDue && t.due !== t.baseDue;
    return `<div style="position:relative;height:${RH}px;border-bottom:1px solid #EDEFF3">
      ${showBase && t.baseDue ? `<div class="gbase" style="left:${r1(bx)}px;width:${r1(bw)}px" title="Hạn gốc: ${viDate(t.baseDue)}"></div>` : ''}
      <div class="gbar s-${t.status}${crit.has(t.code) ? ' crit' : ''}" data-open="${t.id}"
           style="left:${r1(x)}px;width:${r1(w)}px;cursor:pointer"
           title="${esc(t.title)}&#10;${viDate(t.start)} → ${viDate(t.due)}${moved ? ' (hạn gốc ' + viDate(t.baseDue) + ')' : ''}&#10;${STATUS[t.status].label} · ${t.progress || 0}%">
        <div class="fill" style="width:${100 - (t.progress || 0)}%;margin-left:${t.progress || 0}%"></div>
        <span class="lbl">${t.progress || 0}%${isOverdue(t) ? ` <b style="color:#E11D48">trễ ${overdueDays(t)}n</b>` : ''}${moved ? ` <span style="color:#92400E">dời ${diffD(t.baseDue, t.due) > 0 ? '+' : ''}${diffD(t.baseDue, t.due)}n</span>` : ''}</span>
      </div></div>`;
  }).join('');

  /* Hai thanh tieu de duoi day deu mang class .ghead, vi the deu co
     position:sticky;top:0 — cuon doc thi chung dinh lai tren dau khung.
     TUYET DOI khong dat position noi tuyen len chung: style noi tuyen thang
     selector class, nen mot chu "position:relative" o day la du de thanh ngay
     thang khong bao gio dinh nua, ma nhin ma CSS thi van thay sticky. Lan truoc
     dung la bi nhu vay. sticky van la phan tu duoc dinh vi, nen cac vach ngay
     ben trong (position:absolute) van neo dung vao thanh tieu de. */
  box.innerHTML = `<div style="display:flex;min-width:max-content">
    <div style="position:sticky;left:0;z-index:5;width:286px;flex:none;background:#fff;border-right:1px solid var(--line)">
      <div class="ghead gcell-l" style="height:30px;font-weight:700;color:var(--fg-2);font-size:12px">Công việc (${list.length})</div>
      ${left}
    </div>
    <div style="position:relative;width:${r1(W)}px;flex:none">
      <div class="ghead" style="height:30px">${ticks}</div>
      <div style="position:relative" id="gbody">
        ${bars}
        <svg class="gdep" width="${r1(W)}" height="${list.length * RH}" style="position:absolute;top:0;left:0">${arrows}</svg>
        <div class="gtoday" style="left:${r1(X(TODAY) + ppd / 2)}px" title="Hôm nay ${viDate(TODAY)}"></div>
      </div>
    </div></div>`;
}

/* =========================================================================
   6. ƯU TIÊN — ma trận Eisenhower kéo thả
   ========================================================================= */
function renderEisen(M) {
  const fp = $('#ePic').value;
  const live = liveTasks().filter(t => isOpen(t)).filter(t => !fp || t.pic === fp);

  $('#eis').innerHTML = ['q1', 'q2', 'q3', 'q4'].map(k => {
    const list = live.filter(t => eisOf(t) === k).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    return `<div class="eq e${k[1]}" data-eis="${k}">
      <div class="h">${esc(EIS[k].label)}<span class="n">${list.length} việc</span></div>
      <div class="b">${list.map(t => `
        <div class="kcard p${k}" data-open="${t.id}">
          <div class="t">${esc(t.title)}</div>
          <div class="m">${whoHtml(t.pic)} ${stBadge(t)} <span>${dueHtml(t)}</span></div>
        </div>`).join('') || '<div class="empty" style="padding:14px;font-size:12px">Trống</div>'}</div></div>`;
  }).join('');
}

/* =========================================================================
   7. KẾ HOẠCH
   Kế hoạch 1 năm của phòng: mỗi dòng là một NỘI DUNG kế hoạch, gập/mở ra
   danh sách việc đang phục vụ nội dung đó. Màn chỉ theo dõi — bấm một việc
   mở ô chi tiết ở chế độ chỉ xem (xem canEditTask).
   ========================================================================= */
const planOpen = new Set();     // nội dung nào đang mở — giữ nguyên khi vẽ lại

function renderObj(M) {
  $('#objList').innerHTML = M.objProg.map(o => {
    const id = o.o.id;
    const list = M.live.filter(t => t.obj === id)
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    const late = list.filter(isOverdue).length;
    const own = personOf(o.o.owner);
    const idle = o.active === 0 && o.share < 100 && id !== 'o0';

    const head = `<div class="plrow plhead"><span></span><span>Công việc</span><span>PIC</span><span>Tiến độ</span><span>Hạn</span></div>`;
    const rows = list.map(t => {
      const od = overdueDays(t), pc = t.progress || 0;
      const when = od > 0 ? `<b class="r">trễ ${od} ngày</b>`
        : t.due ? `<small>${isDone(t) ? 'đã xong' : 'còn ' + diffD(TODAY, t.due) + ' ngày'}</small>`
        : '<small>chưa có hạn</small>';
      const cls = od > 0 ? 'r' : pc >= 100 ? 'g' : '';
      return `<div class="plrow" data-open="${t.id}" role="button" tabindex="0">
        <span class="plst" style="background:${KB_COLOR[t.status] || '#E11D48'}" title="${esc(STATUS[t.status].label)}"></span>
        <span class="plmain${isDone(t) ? ' is-done' : ''}"><b>${esc(t.title)}</b><small>${esc(t.code)} · ${esc(STATUS[t.status].label)}</small></span>
        <span class="plwho">${whoHtml(t.pic)}</span>
        <span class="plp"><span class="prog ${cls}"><i style="width:${pc}%"></i></span><b>${pc}%</b></span>
        <span class="pldue">${esc(viDate(t.due))}${when}</span>
      </div>`;
    }).join('');

    return `<details class="pl" data-pl="${id}"${planOpen.has(id) ? ' open' : ''}>
      <summary>
        <svg class="caret" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>
        <span class="pname">
          <b>${esc(o.o.name)}</b>
          <small>Niên độ ${esc(o.o.quarter)} · phụ trách ${esc(own ? own.name : '—')} · ${o.n} việc · ${o.hrs}h ước lượng</small>
        </span>
        <span class="pbdg">
          <span class="bdg st-done">${o.done} xong</span>
          <span class="bdg st-in_progress">${o.active} đang chạy</span>
          ${late ? `<span class="bdg st-blocked">${late} trễ</span>` : ''}
          ${idle ? '<span class="bdg st-review">⚠ chưa khởi động</span>' : ''}
        </span>
        <span class="pnum"><span class="bigprog"><i style="width:${o.share}%"></i></span><b>${o.share}%</b></span>
      </summary>
      <div class="pbody">${list.length ? head + rows : '<div class="empty" style="padding:16px">Nội dung này chưa có việc nào.</div>'}</div>
    </details>`;
  }).join('');
}

/* =========================================================================
   MODAL — tạo / sửa việc (thao tác kiểu command dialog)
   ========================================================================= */
let mId = null, mMore = false, mDetail = false, mRo = false;
/* Các việc đang được chọn làm "phụ thuộc", giữ bằng MÃ việc trong lúc modal mở.
   Người dùng chỉ nhìn thấy TÊN, nhưng cái lưu xuống database vẫn là mã:
   tasks.depends_on là text[] mã việc, và Gantt lẫn đường găng đều dựng đồ thị
   theo mã (xem criticalPath). Lưu theo tên thì đổi tên một việc là đứt hết liên
   kết của mọi việc trỏ tới nó — mã việc không bao giờ đổi. */
let mDepSel = [];

/* id TẠM cho bản nháp đang mở trong biểu mẫu. id thật là uuid do Postgres sinh
   lúc insert; bản nháp chỉ cần một khoá không đụng ai để tìm lại trong mảng. */
function newId() {
  const d = new Date();
  return `nhap-${d.getTime()}-${String(Math.floor(Math.random() * 900) + 100)}`;
}

/** UUID v4 THẬT, để gửi xuống cột kiểu uuid.
 *
 *  KHÔNG dùng newId() cho việc này. newId() cố ý sinh mã tạm dạng
 *  "nhap-1797992894625-942" cho dòng chưa tồn tại dưới database — nó không bao
 *  giờ được gửi đi, vì Postgres tự cấp id lúc insert. Tôi đã lỡ dùng nó cho
 *  tasks.recur_group và Postgres từ chối thẳng:
 *      invalid input syntax for type uuid: "nhap-1797992894625-942"
 *  Lỗi chỉ lộ khi ghi thật, vì bộ thử không chạm tới database.
 */
function newGroupId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  /* Dự phòng cho ngữ cảnh không có randomUUID. getRandomValues có ở mọi nơi
     randomUUID có, và thêm vài nơi nữa. */
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;      // phiên bản 4
  b[8] = (b[8] & 0x3f) | 0x80;      // biến thể RFC 4122
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function blankTask() {
  return {
    schema_version: 1, deleted: false, _new: true,
    id: newId(), code: nextTaskCode(), title: '', desc: '',
    pic: ME, coord: '', obj: null, type: 'van_hanh',
    imp: true, urg: false, status: 'todo',
    start: TODAY, due: addD(TODAY, 7), baseDue: null,
    started: null, done: null, progress: 0, est: null, act: null,
    dep: [], blockedReason: null, blockedSince: null, delayTag: null,
    reopen: 0, dueChanges: 0, recur: null, recurGroup: null,
    createdAt: TODAY, order: tasks.length
  };
}
/* ---------- Phụ thuộc: chọn theo TÊN việc, lưu theo MÃ việc ----------
   Danh sách chỉ gồm việc CÙNG PHÒNG với việc đang mở. Đó cũng đúng là phạm vi
   mà tên việc được bắt phải duy nhất (xem uniqueTitleErr và
   db/patch-04-ten-viec-duy-nhat.sql). Gộp cả phòng khác vào thì hai việc trùng
   tên của hai phòng sẽ hiện ra y hệt nhau trong dropdown, không ai phân biệt nổi. */
const depDept = t => deptOfTask(t) || (session ? session.dept : null);
/** Việc có thể chọn làm phụ thuộc cho t: cùng phòng, còn sống, không phải chính nó. */
const depCandidates = t => liveTasks()
  .filter(x => x.code && x.code !== t.code && x.status !== 'cancelled' && deptOfTask(x) === depDept(t))
  .sort((a, b) => a.title.localeCompare(b.title, 'vi'));
/** Mã việc -> tên để hiển thị. Việc đã bị xoá thì KHÔNG im lặng bỏ đi: giữ lại mã
 *  và đánh dấu, vì bỏ đi là âm thầm sửa dữ liệu của người ta. */
const depLabel = code => { const x = taskOfCode(code); return x ? x.title : code + ' (không còn)'; };

/** Chuẩn hoá tên việc để so trùng: bỏ khoảng trắng thừa, không phân biệt HOA/thường.
 *  Phải khớp ĐÚNG cách db/patch-04-ten-viec-duy-nhat.sql dựng chỉ mục, nếu không
 *  giao diện cho lưu mà database từ chối — hoặc tệ hơn, ngược lại. */
const normTitle = s => (s || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
/** Trả về câu báo lỗi nếu tên bị trùng trong CÙNG PHÒNG, hoặc '' nếu không trùng.
 *  Bắt trùng tên là điều kiện để ô "Phụ thuộc" chọn theo tên có nghĩa: hai việc
 *  cùng tên thì dropdown hiện ra hai dòng y hệt nhau, chọn cái nào cũng như nhau.
 *  Đây mới chỉ là lớp giao diện — hàng rào thật là chỉ mục unique ở Postgres. */
function uniqueTitleErr(t, title) {
  const n = normTitle(title);
  const trung = liveTasks().find(x => x.id !== t.id && x.status !== 'cancelled' &&
    deptOfTask(x) === depDept(t) && normTitle(x.title) === n);
  return trung ? `Phòng đã có việc tên này (${trung.code}). Tên việc phải khác nhau để ô "Phụ thuộc" chọn được đúng việc.` : '';
}

const prop = (icon, label, value, err) =>
  `<div class="prop"><span class="pl">${icon}${esc(label)}</span><span class="pv">${value}${err ? `<div class="ferr" id="${err}"></div>` : ''}</span></div>`;
const optList = (arr, cur, fmt, none) =>
  (none ? `<option value="">${esc(none)}</option>` : '') +
  arr.map(x => `<option value="${esc(x.id ?? x[0])}" ${String(cur) === String(x.id ?? x[0]) ? 'selected' : ''}>${esc(fmt(x))}</option>`).join('');

/* =========================================================================
   PHÂN QUYỀN — một chỗ duy nhất quyết định ai được làm gì.
   Hai lớp chồng nhau:
     1. theo MÀN HÌNH: chỉ Bảng việc mới sửa nội dung; Kanban chỉ kéo trạng thái.
     2. theo VAI TRÒ:  nhân viên / trưởng phòng / trưởng khối (xem PERM).
   Đây CHỈ là chặn ở giao diện, để khỏi mời người ta bấm một nút chắc chắn hỏng.
   Hàng rào thật là RLS ở Postgres — xem db/schema.sql. Không bao giờ tin mỗi JS.
   ========================================================================= */
/** Các ô nhân viên được sửa trên việc mình là PIC. Mọi ô khác bị khoá.
 *  Đúng 6 ô này là con số đã chốt với phòng — đừng thêm bớt mà không hỏi lại.
 *  'coord' (phối hợp) CỐ Ý không nằm trong đây: nó là cam kết với bộ phận khác,
 *  cùng loại với PIC và hạn, nên để trưởng phòng giữ. Nếu phòng muốn đổi thì
 *  chỉ cần thêm 'coord' vào mảng này, không phải sửa chỗ nào khác. */
const EMP_FIELDS = ['status', 'progress', 'act', 'desc', 'blockedReason', 'delayTag'];

const myPerm = () => (session ? session.perm : null);
const isBoss = () => myPerm() === 'truong_phong' || myPerm() === 'truong_khoi';
const isMine = t => !!t && t.pic === ME;
const deptOfTask = t => {
  const p = personOf(t.pic);
  return p ? p.dept : (session ? session.dept : null);   // việc chưa gán PIC coi như của phòng mình
};
/** Trưởng khối thấy mọi phòng; còn lại chỉ thấy phòng mình. */
const inMyScope = t => !!session && (myPerm() === 'truong_khoi' || deptOfTask(t) === session.dept);

const canSeeTask     = t => inMyScope(t);
/** Danh sách việc mà người đang đăng nhập được thấy: soft delete + phạm vi phòng
 *  gộp làm một. Mọi màn hình đọc việc đều đi qua đây, nên không màn nào lọt. */
const liveTasks      = () => tasks.filter(t => !t.deleted && canSeeTask(t));
/** Nhân sự và nội dung kế hoạch cũng theo phạm vi ấy: trưởng khối thấy mọi phòng,
 *  còn lại chỉ thấy phòng mình. RLS ở Postgres cũng lọc y hệt — đây chỉ là lớp hiển thị. */
const inScopeDept    = d => !session || myPerm() === 'truong_khoi' || d === session.dept;
const myPeople       = () => people.filter(p => inScopeDept(p.dept));
const myObjectives   = () => objectives.filter(o => inScopeDept(o.dept));
const canEditTask    = t => !!session && inMyScope(t) && (isBoss() || isMine(t));
const canEditField   = (t, f) => isBoss() || (isMine(t) && EMP_FIELDS.includes(f));
const canMoveStatus  = t => canEditTask(t);
const canCreateTask  = () => !!session;
const canSettings    = () => isBoss();
/** Màn hình nào cho phép sửa nội dung việc (lớp 1). */
const editView = () => view === 'table';

/** Câu từ chối nói đúng lý do, để người dùng biết phải nhờ ai. */
function whyNoEdit(t) {
  if (!session) return 'Bạn chưa đăng nhập.';
  if (!inMyScope(t)) return 'Việc này thuộc phòng khác — bạn chỉ xem được.';
  return `Bạn là ${PERM[myPerm()].label.toLowerCase()} nên chỉ sửa được việc mình là PIC. Việc này do ${personOf(t.pic) ? personOf(t.pic).name : 'người khác'} phụ trách — nhờ trưởng phòng đổi giúp.`;
}

/** Tạo việc mới: luôn về Bảng việc trước, vì chỉ ở đó mới được nhập liệu. */
function newTask() {
  if (!canCreateTask()) { toast('Bạn cần đăng nhập để tạo việc.', 'err'); return; }
  if (!editView()) setView('table');
  openModal(null);
}
/** ro: ép chế độ chỉ xem. Bỏ trống thì tự suy ra theo màn đang mở. */
/** @param {object} [preset] Chỉ dùng khi tạo mới: các ô điền sẵn (xem moKySau). */
function openModal(id, ro, preset) {
  const isNew = !id;
  const t = isNew ? Object.assign(blankTask(), preset || {}) : taskOf(id);
  if (!t) { toast('Không tìm thấy việc.', 'err'); return; }
  /* Việc ngoài phạm vi không hiện trên màn nào, nhưng vẫn chặn ở đây phòng khi
     có ai gọi thẳng openModal('T-xxx') bằng mã việc đoán được. */
  if (!isNew && !canSeeTask(t)) { toast('Không tìm thấy việc.', 'err'); return; }
  if (isNew) tasks.push(t);
  mId = t.id; mDetail = false;
  /* chỉ xem khi: bị ép (ro), hoặc không ở Bảng việc, hoặc vai trò không cho sửa việc này */
  mRo = !isNew && (ro === undefined ? (!editView() || !canEditTask(t)) : !!ro);
  /* nhân viên mở việc mình: sửa được, nhưng chỉ một số ô */
  const partial = !isNew && !mRo && !isBoss();

  $('#mHeadTitle').textContent = isNew ? 'Tạo việc mới' : t.title || 'Chi tiết việc';
  $('#mHeadSub').innerHTML = isNew
    ? esc((DEPT[session.dept] ? DEPT[session.dept].name : session.dept) + ' · việc mới')
    : `${esc(t.code)} · ${esc(objOf(t.obj) ? objOf(t.obj).name : 'chưa gắn kế hoạch')}`;
  $('#mSave').textContent = isNew ? 'Tạo việc' : 'Lưu thay đổi';
  $('#mMoreWrap').style.display = isNew && !mRo ? '' : 'none';
  renderModalBody(t, isNew);

  /* chỉ xem: khoá mọi ô nhập, giấu nút lưu */
  $('#mSave').style.display = mRo ? 'none' : '';
  $('#mKbd').style.display = mRo ? 'none' : '';
  $('#mCancel').textContent = mRo ? 'Đóng' : 'Huỷ';
  $('#mNote').innerHTML = '';
  if (mRo) {
    $$('#mBody input, #mBody select, #mBody textarea, #mBody button').forEach(el => el.disabled = true);
    $('#mHeadSub').innerHTML += ' · <b style="color:var(--amber)">chỉ xem</b>';
    $('#mToggleDetail').style.display = 'none';     // mở sẵn phần chi tiết, không cần nút gập
    $('#mDetailBox').style.display = '';
    if (session && !canEditTask(t)) $('#mNote').textContent = whyNoEdit(t);
  } else if (partial) {
    lockFields(t);
    $('#mDetailBox').style.display = '';            // 3/6 ô sửa được nằm trong phần chi tiết
    $('#mToggleDetail').style.display = 'none';
    $('#mNote').innerHTML = 'Bạn là PIC — sửa được <b>trạng thái, tiến độ, giờ thực tế, mô tả, lý do chặn, nguyên nhân trễ</b>. Đổi hạn hay đổi PIC cần trưởng phòng.';
  } else if (isNew && !isBoss()) {
    /* nhân viên tự khai việc: điền đủ form nhưng PIC khoá vào chính mình */
    const pic = $('#mPic');
    pic.value = ME; pic.disabled = true;
    $('#mNote').textContent = 'Việc bạn tự tạo luôn do chính bạn làm PIC. Muốn giao cho người khác thì nhờ trưởng phòng.';
  }

  $('#modal').classList.add('on');
  setTimeout(() => (mRo ? $('#mCancel') : partial ? $('#mProg') : $('#mTitle')).focus(), 10);
}

/** Khoá từng ô theo canEditField — dùng cho nhân viên mở việc mình là PIC. */
const FIELD_EL = {
  title: '#mTitle', desc: '#mDesc', status: '#mStatus', pic: '#mPic', coord: '#mCoord', obj: '#mObj',
  type: '#mType', imp: '#mEis', start: '#mStart', due: '#mDue', est: '#mEst',
  progress: '#mProg', act: '#mAct', dep: '#mDepAdd', blockedReason: '#mBlock', delayTag: '#mDelay',
  recur: '#mRecur'
};
function lockFields(t) {
  Object.entries(FIELD_EL).forEach(([f, sel]) => {
    if (canEditField(t, f)) return;
    const el = $(sel);
    if (!el) return;
    if (el.tagName === 'SPAN') $$(sel + ' button').forEach(b => b.disabled = true);   // .seg
    else el.disabled = true;
    /* Ô phụ thuộc có hai phần: dropdown để THÊM và các nút × để BỎ. Khoá mỗi
       dropdown là vẫn bỏ được phụ thuộc — khoá nửa vời còn tệ hơn không khoá,
       vì nhìn thì tưởng đã chặn. Đánh dấu để renderDepPicker khoá luôn các nút ×,
       và để nó không tự mở lại dropdown ở lần vẽ sau. */
    if (f === 'dep') {
      el.dataset.locked = '1';
      $$('#mDepChips button').forEach(b => b.disabled = true);
    }
  });
}

function renderModalBody(t, isNew) {
  const miss = hygieneMiss(t);
  const segStatus = `<span class="seg" id="mStatus">` + Object.entries(STATUS)
    .filter(([k]) => k !== 'cancelled')
    .map(([k, v]) => `<button type="button" data-st="${k}" class="${t.status === k ? 'on' : ''}">${esc(v.label)}</button>`).join('') + `</span>`;
  const segEis = `<span class="seg" id="mEis">` + ['q1', 'q2', 'q3', 'q4']
    .map(k => `<button type="button" data-q="${k}" class="${eisOf(t) === k ? 'on' : ''}" title="${esc(EIS[k].note)}">${k.toUpperCase()}</button>`).join('') +
    `</span> <span class="muted" style="font-size:11.5px" id="mEisNote">${esc(EIS[eisOf(t)].label)}</span>`;

  $('#mBody').innerHTML = `
    ${!isNew && miss.length ? `<div class="alert yellow" style="margin-bottom:12px"><span class="ic">!</span>
      <div>Thiếu <b>${esc(miss.join(', '))}</b></div></div>` : ''}

    <input id="mTitle" type="text" value="${esc(t.title)}" placeholder="Tên công việc…" autocomplete="off">
    <div class="ferr" id="errTitle"></div>
    <textarea id="mDesc" placeholder="Mô tả thêm (không bắt buộc)…">${esc(t.desc || '')}</textarea>

    <div class="props">
      ${prop(IC.circle, 'Trạng thái', segStatus)}
      ${prop(IC.user, 'Đầu mối (PIC)', `<select id="mPic">${optList(myPeople(), t.pic, p => `${p.name} · ${p.role}`, '— chưa gán —')}</select>`, 'errPic')}
      ${prop(IC.users, 'Phối hợp', `<input id="mCoord" type="text" style="width:100%" value="${esc(t.coord || '')}">`)}
      ${prop(IC.target, 'Kế hoạch', `<select id="mObj">${optList(myObjectives(), t.obj, o => o.name, '— chưa gắn —')}</select>`)}
      ${prop(IC.build, 'Loại việc', `<select id="mType">${optList(Object.entries(WORK_TYPE), t.type, e => e[1])}</select>`)}
      ${prop(IC.flag, 'Ưu tiên', segEis)}
      ${prop(IC.cal, 'Bắt đầu → Hạn', `<input id="mStart" type="date" value="${t.start || ''}"> <span class="muted">→</span> <input id="mDue" type="date" value="${t.due || ''}">`, 'errDue')}
      ${prop(IC.gauge, 'Ước lượng', `<input id="mEst" type="number" min="0" step="1" style="width:84px" value="${t.est ?? ''}" placeholder="giờ"> <span class="muted" style="font-size:12px">giờ</span>`, 'errEst')}
      ${prop(IC.repeat, 'Chu kỳ', `<select id="mRecur">${optList(Object.entries(RECUR), t.recur, e => e[1].label, '— không lặp —')}</select>
        <span class="muted" style="font-size:11.5px" id="mRecurNote">${esc(t.recur ? ghiChuChuKy(t) : 'Việc làm một lần.')}</span>`)}
    </div>

    <div class="lockline">
      <span class="tag">Hạn gốc: ${t.baseDue ? viDate(t.baseDue) : 'ghi khi lưu lần đầu'}</span>
      ${t.dueChanges ? `<span class="tag a">đã dời hạn ${t.dueChanges} lần</span>` : ''}
      ${t.baseDue && t.due && t.due !== t.baseDue ? `<span class="tag r">lệch ${diffD(t.baseDue, t.due) > 0 ? '+' : ''}${diffD(t.baseDue, t.due)} ngày</span>` : ''}
      <span style="width:100%;color:var(--faint)">Hạn gốc khoá vĩnh viễn — mọi chỉ số đúng hạn đo theo nó. Dời hạn vẫn được, nhưng được ghi nhận.</span>
    </div>

    <button type="button" class="btn ghost sm" id="mToggleDetail" style="margin-top:12px">
      ${mDetail ? '− Ẩn chi tiết' : '+ Thêm chi tiết'}</button>
    ${!isNew && t.recur && RECUR[t.recur] ? `<button type="button" class="btn ghost sm" id="mKySau"
      style="margin-top:12px;margin-left:8px" title="Mở biểu mẫu tạo việc kỳ kế tiếp, đã điền sẵn">
      ↻ Tạo việc kỳ sau</button>` : ''}

    <div id="mDetailBox" style="${mDetail ? '' : 'display:none'}">
      <div class="props" style="border-top:0;padding-top:4px">
        ${prop(IC.gauge, 'Tiến độ', `<input id="mProg" type="number" min="0" max="100" step="5" style="width:72px" value="${t.progress || 0}"> <span class="muted" style="font-size:12px">%</span>`, 'errProg')}
        ${prop(IC.clock, 'Giờ thực tế', `<input id="mAct" type="number" min="0" step="1" style="width:84px" value="${t.act ?? ''}" placeholder="giờ">`)}
        ${prop(IC.link, 'Phụ thuộc', `<select id="mDepAdd" style="width:100%"></select>
          <div id="mDepChips" class="depchips"></div>`, 'errDep')}
        ${prop(IC.circle, 'Lý do bị chặn', `<input id="mBlock" type="text" style="width:100%" value="${esc(t.blockedReason || '')}" placeholder="Ví dụ: chờ Pháp chế duyệt mẫu">`)}
        ${prop(IC.tag, 'Nguyên nhân trễ', `<select id="mDelay">${optList(Object.entries(DELAY_TAGS), t.delayTag, e => e[1], '— không ghi nhận —')}</select>`)}
      </div>
      ${!isNew ? `<div class="lockline" style="border-top:1px solid var(--line);padding-top:10px">
        <span>Tạo ${viDate(t.createdAt)}</span><span>·</span>
        <span>bắt tay làm ${t.started ? viDate(t.started) : '—'}</span><span>·</span>
        <span>xong ${t.done ? viDate(t.done) : '—'}</span>
        ${cycleDays(t) !== null ? `<span>· cycle time ${cycleDays(t)} ngày</span>` : ''}
        ${ageDays(t) !== null ? `<span>· đang mở ${ageDays(t)} ngày</span>` : ''}
        ${t.reopen ? `<span class="tag a">đã mở lại ${t.reopen} lần</span>` : ''}</div>` : ''}
    </div>`;

  /* --- tương tác trong modal --- */
  $('#mStatus').addEventListener('click', e => {
    const b = e.target.closest('[data-st]'); if (!b) return;
    $$('#mStatus button').forEach(x => x.classList.toggle('on', x === b));
  });
  $('#mEis').addEventListener('click', e => {
    const b = e.target.closest('[data-q]'); if (!b) return;
    $$('#mEis button').forEach(x => x.classList.toggle('on', x === b));
    $('#mEisNote').textContent = EIS[b.dataset.q].label;
  });
  $('#mToggleDetail').addEventListener('click', () => {
    mDetail = !mDetail;
    $('#mDetailBox').style.display = mDetail ? '' : 'none';
    $('#mToggleDetail').textContent = mDetail ? '− Ẩn chi tiết' : '+ Thêm chi tiết';
  });
  /* Đổi chu kỳ thì cập nhật luôn dòng ghi chú — chọn xong mà không thấy gì đổi
     thì người ta không biết mình vừa hẹn ngày nào. */
  const dongBoGhiChuKy = () => {
    const el = $('#mRecurNote');
    if (!el) return;
    el.textContent = ghiChuChuKy({ recur: $('#mRecur').value || null, due: $('#mDue').value || null });
  };
  if ($('#mRecur')) $('#mRecur').addEventListener('change', dongBoGhiChuKy);
  if ($('#mKySau')) $('#mKySau').addEventListener('click', () => moKySau(mId));

  $('#mDue').addEventListener('change', () => {
    dongBoGhiChuKy();
    const t2 = taskOf(mId);
    if (t2 && t2.baseDue && $('#mDue').value !== t2.baseDue)
      $('#errDue').innerHTML = `<span style="color:var(--amber)">Dời hạn sẽ được ghi nhận (hạn gốc ${viDate(t2.baseDue)} giữ nguyên).</span>`;
    else $('#errDue').textContent = '';
  });

  /* --- phụ thuộc: chọn tên từ dropdown, bỏ bằng nút × trên từng thẻ --- */
  mDepSel = (t.dep || []).slice();
  renderDepPicker(t);
  $('#mDepAdd').addEventListener('change', e => {
    const code = e.target.value;
    if (code && !mDepSel.includes(code)) mDepSel.push(code);
    $('#errDep').textContent = '';
    renderDepPicker(t);
  });
  $('#mDepChips').addEventListener('click', e => {
    const b = e.target.closest('[data-depdel]');
    if (!b || b.disabled) return;
    mDepSel = mDepSel.filter(c => c !== b.dataset.depdel);
    $('#errDep').textContent = '';
    renderDepPicker(t);
  });
}

/** Vẽ lại dropdown + các thẻ đã chọn. Gọi lại sau mỗi lần thêm/bớt. */
function renderDepPicker(t) {
  const sel = $('#mDepAdd'), box = $('#mDepChips');
  if (!sel || !box) return;
  const conLai = depCandidates(t).filter(x => !mDepSel.includes(x.code));
  /* Không còn việc nào để chọn thì nói thẳng lý do, đừng để một dropdown rỗng
     bắt người ta tự đoán là hỏng hay là hết. */
  sel.innerHTML = conLai.length
    ? `<option value="">— chọn việc mà việc này phải chờ —</option>` +
      conLai.map(x => `<option value="${esc(x.code)}">${esc(x.title)}</option>`).join('')
    : `<option value="">${esc(depCandidates(t).length ? 'đã chọn hết việc trong phòng' : 'phòng chưa có việc nào khác')}</option>`;
  /* mRo (chỉ xem) phải tính ở đây chứ không chỉ dựa vào vòng khoá chung chạy một
     lần sau renderModalBody: renderDepPicker còn được gọi lại mỗi lần thêm/bớt,
     và nếu nó tự mở khoá lại thì người chỉ được xem lại sửa được. */
  const khoa = !!sel.dataset.locked || mRo;
  sel.disabled = !conLai.length || khoa;
  box.innerHTML = mDepSel.map(c => {
    const mat = !taskOfCode(c);
    return `<span class="depchip${mat ? ' gone' : ''}">${esc(depLabel(c))}
      <button type="button" data-depdel="${esc(c)}" title="Bỏ phụ thuộc này" aria-label="Bỏ ${esc(depLabel(c))}">×</button></span>`;
  }).join('');
  if (khoa) $$('#mDepChips button').forEach(b => b.disabled = true);
}

function closeModal(cancel) {
  const t = taskOf(mId);
  if (cancel && t && t._new) tasks = tasks.filter(x => x.id !== t.id);
  $('#modal').classList.remove('on');
  mId = null;
  renderAll();
}

async function saveModal() {
  if (mRo) return;                      // chế độ chỉ xem thì không ghi gì
  const t = taskOf(mId);
  if (!t) return;
  const wasNew0 = !!t._new;
  /* Kiểm quyền LẠI ở đây, không tin trạng thái disabled của DOM: ai gọi thẳng
     saveModal() từ console hay bỏ disabled bằng DevTools cũng không ghi được. */
  if (!wasNew0 && !canEditTask(t)) { toast(whyNoEdit(t), 'err'); return; }
  if (wasNew0 && !canCreateTask()) { toast('Bạn chưa đăng nhập.', 'err'); return; }
  /** Nhân viên chỉ ghi được 6 ô; ô nào không có quyền thì GIỮ NGUYÊN giá trị cũ. */
  const put = (f, nv, ov) => (wasNew0 || canEditField(t, f)) ? nv : ov;
  $$('#mBody .ferr').forEach(e => e.textContent = '');
  let bad = false;

  /* Chỉ bắt lỗi những ô người này thực sự được sửa — nếu không, nhân viên sẽ
     không cập nhật nổi tiến độ của một việc mà trưởng phòng quên điền hạn. */
  const chk = f => wasNew0 || canEditField(t, f);

  const title = $('#mTitle').value.trim();
  if (chk('title') && !title) { $('#errTitle').textContent = 'Bắt buộc nhập tên công việc.'; bad = true; }
  else if (chk('title') && title) {
    const dup = uniqueTitleErr(t, title);
    if (dup) { $('#errTitle').textContent = dup; bad = true; }
  }
  const pic = $('#mPic').value || null;
  if (chk('pic') && !pic) { $('#errPic').textContent = 'Mỗi việc phải có đúng 1 đầu mối chịu trách nhiệm.'; bad = true; }
  const start = $('#mStart').value || null, due = $('#mDue').value || null;
  if (chk('due')) {
    if (!due) { $('#errDue').textContent = 'Bắt buộc có hạn — không có hạn thì việc không vào được chỉ số nào.'; bad = true; }
    else if (start && due < start) { $('#errDue').textContent = 'Hạn không được sớm hơn ngày bắt đầu.'; bad = true; }
  }
  const estRaw = $('#mEst').value.trim();
  const est = estRaw === '' ? null : Number(estRaw);
  if (chk('est') && est !== null && !(est > 0)) { $('#errEst').textContent = 'Ước lượng giờ phải lớn hơn 0.'; bad = true; }

  let prog = t.progress || 0, act = t.act, dep = t.dep || [], block = t.blockedReason, delay = t.delayTag;
  if ($('#mProg')) {
    prog = Number($('#mProg').value || 0);
    if (prog < 0 || prog > 100) { $('#errProg').textContent = 'Tiến độ phải trong khoảng 0–100.'; bad = true; }
    const ar = $('#mAct').value.trim(); act = ar === '' ? null : Number(ar);
    /* Lấy từ danh sách đã chọn, không đọc chữ người ta gõ: dropdown chỉ sinh ra
       mã việc có thật nên không còn cửa gõ sai mã. Vẫn giữ hai phép kiểm dưới
       đây phòng trường hợp việc bị người khác xoá trong lúc modal đang mở. */
    dep = mDepSel.slice();
    if (chk('dep')) {
      const mat = dep.filter(d => !taskOfCode(d));
      if (mat.length) {
        $('#errDep').textContent = 'Có việc không còn tồn tại: ' +
          mat.join(', ') + '. Bấm × để bỏ rồi lưu lại.';
        bad = true;
      }
      if (dep.includes(t.code)) { $('#errDep').textContent = 'Một việc không thể phụ thuộc vào chính nó.'; bad = true; }
    }
    block = $('#mBlock').value.trim() || null;
    delay = $('#mDelay').value || null;
  }
  if (bad) { toast('Chưa lưu được — xem các dòng báo đỏ trong biểu mẫu.', 'err'); return; }

  const wasNew = !!t._new, oldDue = t.due, oldSt = t.status;
  const before = taskToRow(t);           // chụp TRƯỚC mọi phép gán dưới đây
  const q = ($('#mEis .on') || {}).dataset ? $('#mEis .on').dataset.q : eisOf(t);
  const qOld = eisOf(t);
  t.title = put('title', title, t.title);
  t.desc  = put('desc', $('#mDesc').value.trim(), t.desc);
  t.pic   = wasNew && !isBoss() ? ME : put('pic', pic, t.pic);   // nhân viên tự khai việc → PIC là chính mình
  t.coord = put('coord', $('#mCoord').value.trim(), t.coord);
  t.obj   = put('obj', $('#mObj').value || null, t.obj);
  t.type  = put('type', $('#mType').value, t.type);
  const qq = put('imp', q, qOld);
  t.imp = EIS[qq].imp; t.urg = EIS[qq].urg;
  t.start = put('start', start, t.start);
  t.due   = put('due', due, t.due);
  t.progress = put('progress', prog, t.progress);
  t.est = put('est', est, t.est);
  t.act = put('act', act, t.act);
  t.dep = put('dep', dep, t.dep);
  t.blockedReason = put('blockedReason', block, t.blockedReason);
  t.delayTag = put('delayTag', delay, t.delayTag);
  t.recur = put('recur', $('#mRecur') ? ($('#mRecur').value || null) : t.recur, t.recur);
  /* Cấp mã chuỗi ngay trong bộ nhớ chứ không để mỗi taskToRow() làm: hai nơi tự
     sinh mã riêng thì dòng trong bộ nhớ và dòng dưới DB mang hai mã khác nhau. */
  if (t.recur && !t.recurGroup) t.recurGroup = newGroupId();
  const stPicked = ($('#mStatus .on') || {}).dataset ? $('#mStatus .on').dataset.st : t.status;
  const newSt = put('status', stPicked, oldSt);

  /* Hạn gốc và số lần dời hạn do TRIGGER trong Postgres làm chủ, không phải chỗ
     này — xem tasks_apply_rules() ở db/schema.sql. Ở đây chỉ báo cho người dùng
     biết họ vừa dời hạn; con số thật lấy từ dòng DB trả về. */
  if (wasNew) delete t._new;
  else if (oldDue !== t.due && t.baseDue) {
    pushActivity(ME, 'dời hạn', t.code, `${diffD(oldDue, t.due) > 0 ? '+' : ''}${diffD(oldDue, t.due)} ngày`);
  }

  syncHold = true;
  try {
    if (newSt !== oldSt) { t.status = oldSt; await moveStatus(t.id, newSt, true); }
    else t.status = newSt;
  } finally { syncHold = false; }
  if (t.status === 'blocked' && !t.blockedSince) t.blockedSince = TODAY;

  const sv = $('#mSave'), svLbl = sv.textContent;
  sv.disabled = true; sv.textContent = 'Đang lưu…';
  let saved;
  try {
    saved = await syncTask(t, wasNew, wasNew ? undefined : diffRow(before, taskToRow(t)));
  } catch (err) {
    /* Việc mới mà ghi hỏng thì bản nháp trong bộ nhớ phải biến mất, không được
       để lại một dòng "đã tạo" mà database không có. writeFailed() đọc lại tất. */
    $('#modal').classList.remove('on'); mId = null;
    await writeFailed(wasNew ? 'Tạo việc mới' : `Lưu "${t.title}"`, err);
    return;
  } finally { sv.disabled = false; sv.textContent = svLbl; }

  pushActivity(ME, wasNew ? 'tạo việc' : 'cập nhật', saved.code);
  toast(wasNew ? `Đã tạo ${saved.code} — hạn gốc khoá ở ${viDate(saved.baseDue)}.` : `Đã lưu "${saved.title}".`, 'ok');

  if (wasNew && mMore) { mId = null; renderAll(); openModal(null); return; }
  $('#modal').classList.remove('on'); mId = null;
  renderAll();
}
/* =========================================================================
   CSV — UTF-8 BOM, ngày yyyy-mm-dd
   ========================================================================= */
function downloadCsv(name, rows) {
  const esc2 = v => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = rows.map(r => r.map(esc2).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}_${TODAY}.csv`;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  toast(`Đã xuất ${name} (${rows.length - 1} dòng).`, 'ok');
}
function csvTasks(list) {
  const head = ['ma_viec', 'ten_cong_viec', 'pic', 'to', 'phoi_hop', 'muc_tieu', 'loai_viec', 'uu_tien_eisenhower', 'quan_trong', 'khan',
    'trang_thai', 'ngay_bat_dau', 'han', 'han_goc', 'ngay_bat_tay_lam', 'ngay_xong', 'tien_do_pct',
    'uoc_luong_gio', 'thuc_te_gio', 'so_ngay_tre_hien_tai', 'do_truot_so_han_goc', 'so_lan_doi_han', 'so_lan_lam_lai',
    'phu_thuoc', 'ly_do_chan', 'nguyen_nhan_tre'];
  return [head].concat(list.map(t => {
    const p = personOf(t.pic);
    return [t.code, t.title, p ? p.name : '', p ? p.team : '', t.coord || '', objOf(t.obj) ? objOf(t.obj).name : '',
      WORK_TYPE[t.type], eisOf(t).toUpperCase(), t.imp ? 1 : 0, t.urg ? 1 : 0,
      STATUS[t.status].label, t.start, t.due, t.baseDue, t.started, t.done, t.progress,
      t.est, t.act, overdueDays(t) || '', slipDays(t) ?? '', t.dueChanges || 0, t.reopen || 0,
      (t.dep || []).join(' '), t.blockedReason, t.delayTag ? DELAY_TAGS[t.delayTag] : ''];
  }));
}

/* =========================================================================
   8. CÀI ĐẶT — dữ liệu nền (nhân sự, nội dung kế hoạch)
   Mở theo VAI TRÒ: trưởng phòng / trưởng khối vào thẳng, nhân viên không vào được.
   (Mã PIN 111 của bản trước đã bỏ — nó không phải bảo mật, và giờ đã có vai trò thật.)
   Chặn ở đây là chặn giao diện. Chặn thật sẽ là RLS ở Postgres — xem db/schema.sql.
   ========================================================================= */

/** số việc còn sống đang dính tới một nhân sự / nội dung kế hoạch */
/* Chỉ xét PIC. "Phối hợp" (coord) là ô chữ tự do — có thể ghi tên phòng ban,
   nhà thầu, người ngoài phòng — nên không khớp được theo id nhân sự. */
const taskOfPerson = id => tasks.filter(t => !t.deleted && t.pic === id);
const taskOfObj    = id => tasks.filter(t => !t.deleted && t.obj === id);

function renderSettings() {
  const ok = canSettings();
  $('#setLock').style.display  = ok ? 'none' : '';
  $('#setPanel').style.display = ok ? '' : 'none';
  if (!ok) {
    $('#setWhy').innerHTML = session
      ? `Bạn đang đăng nhập với vai trò <b>${esc(PERM[myPerm()].label)}</b>. Dữ liệu nền (nhân sự, nội dung kế hoạch) chỉ trưởng phòng hoặc trưởng khối mới sửa được.`
      : 'Bạn chưa đăng nhập.';
    return;
  }

  /* ---- nhân sự ---- */
  $('#setPeopleN').textContent = myPeople().length;
  $('#setPeople').innerHTML =
    `<thead><tr><th style="width:34px"></th><th>Họ tên</th><th style="width:124px">Tên đăng nhập</th>
      <th style="width:140px">Vai trò</th><th>Chức danh</th><th style="width:104px">Tổ</th>
      <th style="width:78px">WIP tối đa</th><th style="width:90px">Giờ/tuần</th>
      <th style="width:80px">Đang giữ</th><th style="width:60px"></th></tr></thead><tbody>` +
    myPeople().map(p => {
      const n = taskOfPerson(p.id).filter(isOpen).length;
      const self = p.id === ME;
      return `<tr data-pid="${p.id}">
        <td>${avHtml(p.id)}</td>
        <td><input data-pf="name" value="${esc(p.name)}"></td>
        <td><input data-pf="username" value="${esc(p.username || '')}" class="mono"></td>
        <td><select data-pf="perm"${self ? ' disabled title="Không tự đổi vai trò của chính mình"' : ''}>${
          optList(Object.entries(PERM), p.perm, e => e[1].label)}</select></td>
        <td><input data-pf="role" value="${esc(p.role)}"></td>
        <td><input data-pf="team" value="${esc(p.team)}"></td>
        <td><input data-pf="wip" type="number" min="1" max="20" value="${p.wip}"></td>
        <td><input data-pf="cap" type="number" min="1" max="80" value="${p.cap}"></td>
        <td><span class="tag${n ? '' : ' muted'}">${n} việc</span></td>
        <td><button class="iconbtn" data-pdel="${p.id}" title="Xoá tài khoản">
          ${svgI('<path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/>', 1.8)}</button></td>
      </tr>`;
    }).join('') + '</tbody>';

  /* ---- nội dung kế hoạch ---- */
  $('#setObjN').textContent = myObjectives().length;
  $('#setObj').innerHTML =
    `<thead><tr><th>Tên nội dung kế hoạch</th><th style="width:110px">Niên độ</th><th style="width:210px">Phụ trách</th>
      <th style="width:84px">Gắn việc</th><th style="width:60px"></th></tr></thead><tbody>` +
    myObjectives().map(o => `<tr data-oid="${o.id}">
        <td><input data-of="name" value="${esc(o.name)}"></td>
        <td><input data-of="quarter" value="${esc(o.quarter)}"></td>
        <td><select data-of="owner">${optList(myPeople(), o.owner, p => p.name, '— chưa gán —')}</select></td>
        <td><span class="tag${taskOfObj(o.id).length ? '' : ' muted'}">${taskOfObj(o.id).length} việc</span></td>
        <td><button class="iconbtn" data-odel="${o.id}" title="Xoá nội dung kế hoạch">
          ${svgI('<path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/>', 1.8)}</button></td>
      </tr>`).join('') + '</tbody>';

  $('#noOwner').innerHTML = optList(myPeople(), ME, p => p.name, '— chưa gán —');

  /* ---- danh mục cố định ---- */
  const chips = (title, items) =>
    `<div class="catrow"><span class="catlab">${esc(title)}</span>
      <span class="catv">${items.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</span></div>`;
  $('#setCat').innerHTML =
    chips('Trạng thái việc', Object.values(STATUS).map(s => s.label)) +
    chips('Loại việc', Object.values(WORK_TYPE)) +
    chips('Ô ưu tiên', Object.values(EIS).map(e => e.label)) +
    chips('Nhãn nguyên nhân trễ', Object.values(DELAY_TAGS));
}

async function addPerson() {
  if (!canSettings()) { toast("Chỉ trưởng phòng hoặc trưởng khối mới sửa được dữ liệu nền.", "err"); return; }
  const name = $('#npName').value.trim(), role = $('#npRole').value.trim(), team = $('#npTeam').value.trim();
  const wip = parseInt($('#npWip').value, 10), cap = parseInt($('#npCap').value, 10);
  $('#errPerson').textContent = '';
  if (!name) { $('#errPerson').textContent = 'Bắt buộc nhập họ tên.'; return; }
  if (people.some(p => p.name.toLowerCase() === name.toLowerCase())) { $('#errPerson').textContent = 'Đã có người trùng tên.'; return; }
  if (!(wip >= 1) || !(cap >= 1)) { $('#errPerson').textContent = 'WIP và giờ/tuần phải lớn hơn 0.'; return; }
  const user = ($('#npUser').value || '').trim().toLowerCase();
  if (!user) { $('#errPerson').textContent = 'Bắt buộc có tên đăng nhập.'; return; }
  if (!/^[a-z0-9_.]+$/.test(user)) { $('#errPerson').textContent = 'Tên đăng nhập chỉ gồm chữ thường, số, dấu chấm và gạch dưới.'; return; }
  if (people.some(p => p.username === user)) { $('#errPerson').textContent = 'Tên đăng nhập đã có người dùng.'; return; }
  const perm = $('#npPerm').value;
  /* Ô chọn đã lọc sẵn, nhưng vẫn kiểm lại ở đây — không tin giá trị đến từ DOM. */
  if (!PERM[perm]) { $('#errPerson').textContent = 'Vai trò không hợp lệ.'; return; }
  if (perm === 'truong_khoi' && myPerm() !== 'truong_khoi') { $('#errPerson').textContent = 'Chỉ trưởng khối mới cấp được vai trò trưởng khối.'; return; }

  /* Thêm HỒ SƠ NHÂN SỰ, chưa phải tài khoản đăng nhập: user_id để null. Người
     này gán việc được ngay, nhưng chưa đăng nhập được. Cấp tài khoản phải tạo
     auth.users — việc đó cần service_role key, mà key đó tuyệt đối không được
     có mặt trong trình duyệt; nó nằm ở Edge Function admin-create-user. */
  const { data, error } = await sb.from('people').insert({
    dept_id: session.dept, username: user, full_name: name,
    job_title: role || '—', team: team || '—',
    perm, wip_limit: wip, weekly_cap: cap, active: true
  }).select(PERSON_COLS).single();
  if (error) {
    $('#errPerson').textContent = error.code === '23505'
      ? 'Tên đăng nhập đã có người dùng (database từ chối).'
      : 'Không thêm được: ' + error.message;
    return;
  }
  people.push(mapPerson(data));
  ['#npName', '#npRole', '#npTeam', '#npUser'].forEach(s => $(s).value = '');
  toast(`Đã thêm ${name}. CHƯA có tài khoản đăng nhập — gán việc được, nhưng chưa vào được app.`, 'ok');
  log(`Thêm nhân sự ${name} (${data.id}) · ${PERM[perm].label} · WIP ${wip} · ${cap}h/tuần · chưa cấp tài khoản`, 'ok');
  fillSelects(); renderAll();
}

async function delPerson(id) {
  if (!canSettings()) { toast("Chỉ trưởng phòng hoặc trưởng khối mới sửa được dữ liệu nền.", "err"); return; }
  const p = personOf(id); if (!p) return;
  if (!inScopeDept(p.dept)) { toast('Tài khoản này thuộc phòng khác — chỉ trưởng khối mới sửa được.', 'err'); return; }
  const used = taskOfPerson(id);
  if (used.length) {
    toast(`Không xoá được ${p.name}: còn ${used.length} việc đang gắn (${used.slice(0, 3).map(t => t.code).join(', ')}${used.length > 3 ? '…' : ''}).`, 'err');
    return;
  }
  if (objectives.some(o => o.owner === id)) { toast(`Không xoá được ${p.name}: đang phụ trách một nội dung kế hoạch.`, 'err'); return; }
  if (id === ME) { toast('Không xoá được người đang đăng nhập.', 'err'); return; }

  const { error } = await sb.from('people').delete().eq('id', id);
  if (error) {
    /* 23503 = khoá ngoại còn tham chiếu. Lược đồ để on delete restrict đúng như
       README hứa, nên database vẫn chặn kể cả khi mấy lệnh kiểm ở trên sót. */
    await writeFailed(error.code === '23503'
      ? `Xoá ${p.name} bị database chặn vì còn dữ liệu tham chiếu`
      : `Xoá nhân sự ${p.name}`, error);
    return;
  }
  people = people.filter(x => x.id !== id);
  toast(`Đã xoá nhân sự: ${p.name}`, 'ok');
  log(`Xoá nhân sự ${p.name} (${id})`, 'warn');
  fillSelects(); renderAll();
}

async function addObj() {
  if (!canSettings()) { toast("Chỉ trưởng phòng hoặc trưởng khối mới sửa được dữ liệu nền.", "err"); return; }
  const name = $('#noName').value.trim(), q = $('#noQ').value.trim(), owner = $('#noOwner').value || null;
  $('#errObj').textContent = '';
  if (!name) { $('#errObj').textContent = 'Bắt buộc nhập tên nội dung kế hoạch.'; return; }
  if (objectives.some(o => o.name.toLowerCase() === name.toLowerCase())) { $('#errObj').textContent = 'Đã có nội dung trùng tên.'; return; }
  const { data, error } = await sb.from('objectives').insert({
    dept_id: session.dept, name, owner_id: owner,
    fiscal_year: q || String(new Date().getFullYear())
  }).select(OBJ_COLS).single();
  if (error) { $('#errObj').textContent = 'Không thêm được: ' + error.message; return; }
  objectives.push(mapObj(data));
  $('#noName').value = ''; $('#noQ').value = '';
  toast(`Đã thêm nội dung kế hoạch: ${name}`, 'ok');
  log(`Thêm nội dung kế hoạch ${name} (${data.id})`, 'ok');
  fillSelects(); renderAll();
}

async function delObj(id) {
  if (!canSettings()) { toast("Chỉ trưởng phòng hoặc trưởng khối mới sửa được dữ liệu nền.", "err"); return; }
  const o = objOf(id); if (!o) return;
  if (!inScopeDept(o.dept)) { toast('Nội dung này thuộc phòng khác — chỉ trưởng khối mới sửa được.', 'err'); return; }
  const used = taskOfObj(id);
  if (used.length) {
    toast(`Không xoá được "${o.name}": còn ${used.length} việc đang gắn.`, 'err');
    return;
  }
  const { error } = await sb.from('objectives').delete().eq('id', id);
  if (error) { await writeFailed(`Xoá nội dung kế hoạch "${o.name}"`, error); return; }
  objectives = objectives.filter(x => x.id !== id);
  toast(`Đã xoá nội dung kế hoạch: ${o.name}`, 'ok');
  log(`Xoá nội dung kế hoạch ${o.name} (${id})`, 'warn');
  fillSelects(); renderAll();
}

/** Tên ô trên màn hình ↔ tên cột trong Postgres. Giao diện dùng tên ngắn
    (wip, cap, role…), database dùng tên đầy đủ. Một bảng ánh xạ, khỏi lẫn. */
const PERSON_COL = { perm: 'perm', username: 'username', name: 'full_name', role: 'job_title', team: 'team', wip: 'wip_limit', cap: 'weekly_cap' };
const OBJ_COL    = { name: 'name', quarter: 'fiscal_year', owner: 'owner_id' };

/** sửa tại chỗ 1 ô của nhân sự / nội dung kế hoạch */
async function editMaster(el) {
  if (!canSettings()) { toast("Chỉ trưởng phòng hoặc trưởng khối mới sửa được dữ liệu nền.", "err"); return; }
  const trP = el.closest('[data-pid]'), trO = el.closest('[data-oid]');

  if (trP) {
    const p = personOf(trP.dataset.pid), f = el.dataset.pf; if (!p) return;
    if (!inScopeDept(p.dept)) { renderSettings(); toast('Tài khoản này thuộc phòng khác — chỉ trưởng khối mới sửa được.', 'err'); return; }
    if (!PERSON_COL[f]) return;
    let val;
    if (f === 'perm') {
      if (p.id === ME) { el.value = p.perm; toast('Không tự đổi vai trò của chính mình.', 'err'); return; }
      if (p.perm === 'truong_khoi' && myPerm() !== 'truong_khoi') { el.value = p.perm; toast('Chỉ trưởng khối mới đổi được vai trò của trưởng khối.', 'err'); return; }
      if (el.value === 'truong_khoi' && myPerm() !== 'truong_khoi') { el.value = p.perm; toast('Chỉ trưởng khối mới cấp được vai trò trưởng khối.', 'err'); return; }
      log(`Nhân sự ${p.name}: vai trò ${PERM[p.perm].label} → ${PERM[el.value].label}`, 'warn');
      val = el.value;
    } else if (f === 'username') {
      const v = el.value.trim().toLowerCase();
      if (!v) { el.value = p.username; toast('Tên đăng nhập không được để trống.', 'err'); return; }
      if (!/^[a-z0-9_.]+$/.test(v)) { el.value = p.username; toast('Tên đăng nhập chỉ gồm chữ thường, số, dấu chấm và gạch dưới.', 'err'); return; }
      if (people.some(x => x.id !== p.id && x.username === v)) { el.value = p.username; toast('Tên đăng nhập đã có người dùng.', 'err'); return; }
      /* Đổi tên hiển thị ngắn, KHÔNG đổi thứ dùng để đăng nhập: đăng nhập bằng
         email ở auth.users, màn hình này không chạm tới được. */
      log(`Nhân sự ${p.name}: tên đăng nhập "${p.username}" → "${v}"`);
      val = v; el.value = v;
    } else if (f === 'name' || f === 'role' || f === 'team') {
      const v = el.value.trim();
      if (!v) { el.value = p[f]; toast('Không được để trống.', 'err'); return; }
      log(`Nhân sự ${p.name}: ${f} "${p[f]}" → "${v}"`);
      val = v;
    } else {
      const v = parseInt(el.value, 10);
      if (!(v >= 1)) { el.value = p[f]; toast('Giá trị phải lớn hơn 0.', 'err'); return; }
      log(`Nhân sự ${p.name}: ${f} ${p[f]} → ${v}`);
      val = v;
    }
    const { data, error } = await sb.from('people')
      .update({ [PERSON_COL[f]]: val }).eq('id', p.id).select(PERSON_COLS).single();
    if (error || !data) { await writeFailed(`Sửa ${f} của ${p.name}`, error || new Error('bạn không có quyền sửa mục này.')); return; }
    const i = people.findIndex(x => x.id === p.id);
    if (i >= 0) people[i] = mapPerson(data);

  } else if (trO) {
    const o = objOf(trO.dataset.oid), f = el.dataset.of; if (!o) return;
    if (!inScopeDept(o.dept)) { renderSettings(); toast('Nội dung này thuộc phòng khác — chỉ trưởng khối mới sửa được.', 'err'); return; }
    if (!OBJ_COL[f]) return;
    let val;
    if (f === 'owner') { val = el.value || null; }
    else {
      const v = el.value.trim();
      if (!v) { el.value = o[f]; toast('Không được để trống.', 'err'); return; }
      log(`Nội dung kế hoạch ${o.name}: ${f} "${o[f]}" → "${v}"`);
      val = v;
    }
    const { data, error } = await sb.from('objectives')
      .update({ [OBJ_COL[f]]: val }).eq('id', o.id).select(OBJ_COLS).single();
    if (error || !data) { await writeFailed(`Sửa ${f} của "${o.name}"`, error || new Error('bạn không có quyền sửa mục này.')); return; }
    const i = objectives.findIndex(x => x.id === o.id);
    if (i >= 0) objectives[i] = mapObj(data);

  } else return;

  fillSelects(); renderAll();
}
/* =========================================================================
   RENDER + ĐIỀU HƯỚNG
   ========================================================================= */
const VIEW_TITLE = {
  dash: 'Tổng quan', table: 'Bảng việc', kanban: 'Kanban', gantt: 'Gantt',
  eisen: 'Ưu tiên', obj: 'Kế hoạch', settings: 'Cài đặt'
};
/** tab phía trên ánh xạ sang view nào */
const TAB_VIEW = { dash: 'dash', mine: 'table' };

function setView(v, fromTab) {
  if (!VIEW_TITLE[v]) v = 'dash';                    // màn không tồn tại → về Tổng quan
  /* Nút Cài đặt đã ẩn với nhân viên, nhưng vẫn phải chặn ở đây: gọi thẳng
     setView('settings') từ console hay từ một link cũ cũng không vào được. */
  if (v === 'settings' && !canSettings()) {
    if (session) toast('Chỉ trưởng phòng hoặc trưởng khối mới vào được Cài đặt.', 'warn');
    v = 'dash';
  }
  view = v;
  $$('#nav button[data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $('#vtitle').textContent = VIEW_TITLE[v];
  $('#greet').textContent = VIEW_TITLE[v];
  $$('#tabs button').forEach(b => b.classList.toggle('on', TAB_VIEW[b.dataset.tab] === v && (!fromTab || b.dataset.tab === fromTab)));
  if (!$$('#tabs button.on').length) $$('#tabs button').forEach(b => b.classList.remove('on'));
  $('#content').scrollTop = 0;
  renderAll();
}

/* =========================================================================
   NHẮC VIỆC — phần vẽ. Luật và phạm vi nằm ở computeAlerts(), không nằm đây.
   ========================================================================= */
let bellOpen = false;      // panel chuông đang mở?
let sideId   = null;       // id việc đang hiện ở card gọn bên cạnh

/** Số trên chuông. Bằng 0 thì ẩn hẳn, không hiện số 0. */
function renderBell(A) {
  const el = $('#bellCnt'), btn = $('#btnBell');
  if (!el || !btn) return;
  el.textContent = A.n > 99 ? '99+' : String(A.n);
  el.hidden = A.n === 0;
  btn.title = A.n ? `${A.n} việc cần bạn xử lý` : 'Không có nhắc việc nào';
  if (bellOpen) renderBellPanel(A);
}

const MOI_NHOM_TOI_DA = 5;   // panel là chỗ liếc nhanh, không phải chỗ đọc danh sách dài

function renderBellPanel(A) {
  const p = $('#bellPanel');
  if (!p) return;
  if (!A.n) {
    p.innerHTML = `<div class="bh">Nhắc việc</div>
      <div class="empty">Không có việc nào cần bạn xử lý.<br>Mọi thứ đang đúng hạn và đủ thông tin.</div>`;
    return;
  }
  let h = `<div class="bh">Nhắc việc<span class="sp"></span>
    <span class="tag">${A.n} mục</span></div>`;
  ['do', 'cam', 'vang', 'dinh_ky'].forEach(k => {
    const ds = A.theoNhom[k];
    if (!ds.length) return;
    const S = ALERT_SEV[k];
    h += `<div class="bsec">${esc(S.label)} · ${ds.length}</div>`;
    ds.slice(0, MOI_NHOM_TOI_DA).forEach(x => {
      /* Dòng định kỳ mở BIỂU MẪU TẠO VIỆC, không mở card chỉ-xem như các dòng
         khác — việc kỳ sau chưa tồn tại thì không có gì mà xem. */
      const moc = x.sev === 'dinh_ky'
        ? `data-kysau="${esc(x.task.id)}"`
        : `data-alert="${esc(x.task.id)}"`;
      h += `<button type="button" class="alert ${S.tone}" ${moc} data-ma="${esc(x.ma)}">
        <span class="ic">${S.ic}</span>
        <div><span class="nm">${esc(x.sev === 'dinh_ky' ? x.ten : x.task.title)}</span>
        <span class="d">${esc(x.chu)}</span></div></button>`;
    });
    /* Còn dư thì KHÔNG nhồi hết vào popup — đẩy sang Bảng việc, chỗ đọc được tử tế. */
    if (ds.length > MOI_NHOM_TOI_DA)
      h += `<button type="button" class="more" data-bellmore="${esc(k)}">
        Còn ${ds.length - MOI_NHOM_TOI_DA} mục nữa — xem trong Bảng việc →</button>`;
  });
  p.innerHTML = h;
}

function toggleBell(mo) {
  bellOpen = mo === undefined ? !bellOpen : !!mo;
  const p = $('#bellPanel'), b = $('#btnBell');
  if (!p || !b) return;
  p.hidden = !bellOpen;
  b.setAttribute('aria-expanded', String(bellOpen));
  if (bellOpen) renderBellPanel(computeAlerts(computeMetrics()));
}

/** Card gọn bên phải. CHỈ XEM — muốn sửa thì bấm "Mở việc". */
function openSide(id) {
  sideId = id;
  renderSide();
}
function closeSide() {
  sideId = null;
  const el = $('#sideCard');
  if (el) { el.hidden = true; el.innerHTML = ''; }
}
/** @param {object} [A] kết quả computeAlerts; bỏ trống thì tự tính. Người gọi nào
 *  đã có sẵn thì truyền vào — mỗi lần vẽ gọi computeMetrics() ba lần là phí. */
function renderSide(A) {
  const el = $('#sideCard');
  if (!el) return;
  const t = sideId ? taskOf(sideId) : null;
  /* Việc biến mất (bị xoá, người khác đổi) thì đóng card chứ đừng hiện khung rỗng. */
  if (!t) { closeSide(); return; }

  A = A || computeAlerts(computeMetrics());
  const cua = A.items.filter(x => x.task.id === t.id);
  const who = personOf(t.pic);
  const od = overdueDays(t);

  const dong = (k, v) => `<div class="scrow"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`;
  el.innerHTML = `
    <div class="sch">
      <h2>${esc(t.title)}</h2>
      <button class="iconbtn" id="sideClose" aria-label="Đóng">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </div>
    <div class="scode">${esc(t.code || '')}</div>

    ${cua.length ? `<div style="margin:11px 0 3px">${cua.map(x => {
      const S = ALERT_SEV[x.sev];
      return `<div class="alert ${S.tone}" style="margin-bottom:6px">
        <span class="ic">${S.ic}</span>
        <div>${esc(x.chu)}${x.field ? `<div class="d">Cần điền: <b>${esc(FIELD_LABEL[x.field] || x.field)}</b></div>` : ''}</div>
      </div>`;
    }).join('')}</div>` : ''}

    ${dong('Trạng thái', esc(STATUS[t.status] ? STATUS[t.status].label : t.status))}
    ${dong('Đầu mối', who ? esc(who.name) : '<span class="muted">chưa gán</span>')}
    ${dong('Hạn', t.due ? esc(viDate(t.due)) + (od ? ` <b style="color:var(--rose)">trễ ${od} ngày</b>` : '')
                        : '<span class="muted">chưa đặt</span>')}
    ${dong('Tiến độ', (t.progress || 0) + '%')}
    ${t.est != null ? dong('Ước lượng', t.est + ' giờ') : ''}
    ${t.act != null ? dong('Giờ thực tế', t.act + ' giờ') : ''}
    ${t.blockedReason ? dong('Lý do bị chặn', esc(t.blockedReason)) : ''}
    ${t.delayTag ? dong('Nguyên nhân trễ', esc(DELAY_TAGS[t.delayTag] || t.delayTag)) : ''}

    <div class="scfoot">
      <button class="btn" id="sideOpen">Mở việc</button>
    </div>`;
  el.hidden = false;
  $('#sideClose').addEventListener('click', closeSide);
  /* Card này chỉ để xem. Sửa thì dùng đúng hộp sửa sẵn có — không dựng biểu mẫu
     thứ hai, vì hai biểu mẫu cho cùng một việc là hai chỗ phải nhớ sửa song song. */
  $('#sideOpen').addEventListener('click', () => openModal(t.id));
}

function greeting() {
  const h = new Date().getHours();
  const me = personOf(ME);
  const w = h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  return `${w}, ${me ? me.name.split(' ').slice(-1)[0] : 'bạn'}`;
}
function renderChrome(M) {
  const me = personOf(ME);
  if (me) {
    $('#meName').textContent = me.name;
    /* chức danh (chữ tự do) · vai trò hệ thống (thứ quyết định quyền).
       Nhiều người có chức danh trùng tên vai trò — khỏi lặp lại hai lần. */
    const pl = PERM[me.perm] ? PERM[me.perm].label : '—';
    $('#meRole').textContent = me.role === pl ? pl : `${me.role} · ${pl}`;
    $('#meRole').title = PERM[me.perm] ? PERM[me.perm].hint : '';
    $('#meAv').textContent = initials(me.name);
    $('#meAv').style.background = avColor(me.id);
  }
  /* Nút không dùng được thì giấu hẳn, đỡ mời người ta bấm vào chỗ sẽ bị từ chối. */
  const setBtn = $('#nav button[data-v="settings"]');
  if (setBtn) setBtn.hidden = !canSettings();
  const setSec = setBtn ? setBtn.previousElementSibling : null;
  if (setSec && setSec.classList.contains('navsec')) setSec.hidden = !canSettings();
  $('#btnNew').hidden = !canCreateTask();
  $('#hello').textContent = greeting();
  $('#cntTable').textContent = M.open.length;
  $('#cntKanban').textContent = M.wipTotal;
  /* Chuông và card gọn vẽ lại cùng mọi thứ khác: sửa xong một việc là cái nhắc
     tự biến mất, không cần cơ chế "đánh dấu đã đọc" nào. */
  const A = computeAlerts(M);
  renderBell(A);
  if (sideId) renderSide(A);
  $('#todayPill').innerHTML = `${IC.cal.replace('<svg', '<svg width="14" height="14"')}<span>${viDate(TODAY)}</span>`;
}

function renderAll() {
  const M = computeMetrics();
  renderChrome(M);
  if (view === 'dash') renderDash(M);
  if (view === 'table') renderTable();
  if (view === 'kanban') renderKanban();
  if (view === 'gantt') renderGantt();
  if (view === 'eisen') renderEisen(M);
  if (view === 'obj') renderObj(M);
  if (view === 'settings') renderSettings();
}

function fillSelects() {
  const keep = {};                                   // giữ nguyên lựa chọn đang lọc
  ['#fPic', '#gPic', '#kPic', '#ePic', '#dPic', '#fObj', '#gObj', '#fStatus'].forEach(s => { const el = $(s); if (el) keep[s] = el.value; });
  const ppl = myPeople(), objs = myObjectives();
  const picOpts = `<option value="">Tất cả PIC</option><option value="_none">— chưa gán —</option>` +
    ppl.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  const objOpts = `<option value="">Tất cả nội dung kế hoạch</option><option value="_none">— chưa gắn —</option>` +
    objs.map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join('');
  $('#fPic').innerHTML = picOpts; $('#gPic').innerHTML = picOpts; $('#kPic').innerHTML = picOpts;
  /* Tổng quan: nói rõ "Cả phòng" chứ không phải "Tất cả PIC" — ở màn này con số
     mặc định là của cả phòng ban, đó mới là thứ người đọc cần hiểu. */
  if ($('#dPic')) $('#dPic').innerHTML =
    `<option value="">Cả phòng ban</option><option value="_none">— việc chưa gán ai —</option>` +
    ppl.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  $('#ePic').innerHTML = `<option value="">Tất cả PIC</option>` + ppl.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  $('#fObj').innerHTML = objOpts; $('#gObj').innerHTML = objOpts;
  $('#fStatus').innerHTML = `<option value="">Tất cả trạng thái</option>` +
    Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  /* Ô chọn vai trò khi thêm tài khoản mới. Trưởng phòng không cấp được vai trưởng khối,
     nên bỏ hẳn lựa chọn đó ra khỏi danh sách thay vì để bấm rồi mới báo lỗi. */
  const npPerm = $('#npPerm');
  if (npPerm) {
    const prev = npPerm.value;
    npPerm.innerHTML = Object.entries(PERM)
      .filter(([k]) => k !== 'truong_khoi' || myPerm() === 'truong_khoi')
      .map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
    if (prev && [...npPerm.options].some(o => o.value === prev)) npPerm.value = prev;
  }
  Object.entries(keep).forEach(([s, v]) => { const el = $(s); if (el && v && [...el.options].some(o => o.value === v)) el.value = v; });
}

/* =========================================================================
   ĐĂNG NHẬP / ĐĂNG XUẤT
   Supabase Auth giữ mật khẩu (đã băm), RLS ở Postgres giữ phân quyền.
   Trình duyệt không so mật khẩu và không quyết định quyền của ai cả.
   ========================================================================= */

function showLogin(msg) {
  $('#shell').hidden = true;
  $('#login').classList.add('on');
  $('#errLogin').textContent = msg || '';
  $('#luser').value = ''; $('#lpw').value = '';
  setTimeout(() => $('#luser').focus(), 10);
}

/* Đã biết chắc p là ai thì mở app. */
function enterApp(p) {
  session = { personId: p.id, perm: p.perm, dept: p.dept, block: p.block, at: new Date() };
  ME = p.id;
  $('#errLogin').textContent = '';
  $('#luser').value = ''; $('#lpw').value = '';
  $('#login').classList.remove('on');
  $('#shell').hidden = false;

  /* Tên phòng/khối lấy từ database, không để chữ cứng trong HTML: phòng thứ hai
     dùng app này sẽ nhìn thấy tên phòng của chính họ, không phải của phòng đầu. */
  const dn = DEPT[p.dept] ? DEPT[p.dept].name : p.dept;
  const bn = BLOCK[p.block] ? BLOCK[p.block].name : '';
  /* Bỏ chữ "Phòng" đầu tên vì ngay trên nó đã có nhãn "Phòng ban" rồi. Khớp cả
     dạng có dấu lẫn không dấu — tên phòng do người ta gõ vào database, không
     chắc lúc nào cũng bỏ dấu đúng kiểu mình đoán. */
  const dnNgan = dn.replace(/^ph[òo]ng\s+/i, '');
  $('#btnTeam .txt b').textContent = dnNgan;
  /* Ô vuông cạnh tên phòng: chữ cái đầu của CHÍNH phòng đó, không phải chữ cứng.
     Logo CAQ đã nằm ngay trên nó rồi, để thêm một chữ "T" nữa là thừa và sai —
     ô này nói "bạn đang xem phòng nào", không phải "app tên gì". */
  $('#btnTeam .logo').textContent = (dnNgan.trim()[0] || '?').toUpperCase();
  /* Ô tên phòng rộng cố định, tên dài thì CSS cắt bớt bằng dấu "…". Gắn tên đầy
     đủ vào title để rê chuột là đọc được trọn vẹn — kể cả phòng nào sau này có
     tên dài hơn nữa. Đây là chữ hiện cho người dùng nên dùng tên thật, không
     phải câu mô tả chung chung. */
  $('#btnTeam').title = dn + (bn ? ' · ' + bn : '');
  $('#statusPill').textContent = dn + (bn ? ' · ' + bn : '');

  log(`Đăng nhập: ${p.name} · ${PERM[p.perm].label} · ${dn}`, 'ok');
  fillSelects();
  setView('dash', 'dash');
}

async function doLogin() {
  const email = $('#luser').value.trim().toLowerCase();
  const pw = $('#lpw').value;
  const fail = m => { $('#errLogin').textContent = m; $('#lpw').value = ''; $('#lpw').focus(); };

  if (!email || !pw) { fail('Nhập đủ email và mật khẩu.'); return; }
  if (!sb) { fail('Chưa kết nối được máy chủ. Thử tải lại trang; nếu vẫn vậy thì báo người quản trị.'); return; }

  const btn = $('#btnLogin'), was = btn.textContent;
  btn.disabled = true; btn.textContent = 'Đang đăng nhập…';
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password: pw });
    /* Supabase cố tình trả cùng một lỗi cho "không có tài khoản" và "sai mật
       khẩu" — không để ai dò ra email nào có thật. Không dịch chi tiết hơn. */
    if (error) { fail('Email hoặc mật khẩu không đúng.'); return; }

    /* Đăng nhập được KHÔNG có nghĩa là có hồ sơ nhân sự. Một auth.users không
       gắn dòng people nào thì my_person() là null, RLS không cho thấy gì cả —
       phải nói rõ chứ đừng thả người ta vào một app trống trơn. */
    const { data: row, error: e2 } = await sb.from('people')
      .select('id, active').eq('user_id', data.user.id).maybeSingle();
    if (e2)   { fail('Đăng nhập được nhưng không đọc nổi hồ sơ nhân sự: ' + e2.message); await sb.auth.signOut(); return; }
    if (!row) { fail('Tài khoản này chưa được gắn hồ sơ nhân sự. Nhờ trưởng phòng tạo lại ở màn Cài đặt.'); await sb.auth.signOut(); return; }
    if (row.active === false) { fail('Tài khoản này đã bị khoá. Liên hệ trưởng phòng.'); await sb.auth.signOut(); return; }

    btn.textContent = 'Đang tải dữ liệu…';
    await loadFromDb();
    const me = people.find(x => x.id === row.id);
    if (!me) { fail('Lạ: đọc được hồ sơ nhưng không thấy trong danh sách nhân sự.'); await sb.auth.signOut(); return; }
    enterApp(me);
  } catch (err) {
    fail('Lỗi kết nối: ' + errText(err));
  } finally {
    btn.disabled = false; btn.textContent = was;
  }
}

async function logout() {
  closeCfm();
  if ($('#modal').classList.contains('on')) closeModal(true);
  const p = personOf(ME);
  if (p) log(`Đăng xuất: ${p.name}`, 'warn');
  session = null; ME = null;
  people = []; objectives = []; tasks = []; activity = [];   // không để dữ liệu phòng nằm lại sau khi đăng xuất
  dashPic = ''; mDepSel = [];                                // kể cả bộ lọc: id người của phòng cũ không được sống sang phiên sau
  toggleBell(false); closeSide();                            // và nhắc việc của người cũ không được nằm lại trên màn hình
  $('#log').classList.remove('on');
  if (sb) { try { await sb.auth.signOut(); } catch (e) { log('Đăng xuất Supabase lỗi: ' + errText(e), 'err'); } }
  showLogin('Đã đăng xuất. Đăng nhập lại để tiếp tục.');
}

/* =========================================================================
   POSTGRES — ĐỌC VÀ GHI
   -------------------------------------------------------------------------
   Không lọc theo phòng hay theo người ở đây: RLS mới là thứ quyết định ai thấy
   gì và ai ghi được gì. Mọi kiểm tra quyền trong JavaScript chỉ để GIAO DIỆN
   khỏi mời người ta bấm một nút chắc chắn hỏng — nó không phải hàng rào. Nếu
   truy vấn trả về việc của phòng khác, hoặc nhân viên ghi được cột bị khoá, thì
   đó là lỗ hổng RLS và phải sửa ở db/schema.sql, không phải sửa ở file này.

   NGUYÊN TẮC GHI: gửi thay đổi lên trước, rồi lấy DÒNG DB TRẢ VỀ làm sự thật.
   Trigger trong Postgres mới là nơi quyết định done_date, due_changes,
   reopen_count, progress khi xong, và khoá baseline_due_date. Chép lại logic đó
   bằng JavaScript là cách chắc chắn để hai bên lệch nhau. Xem syncTask().
   ========================================================================= */

const errText = e => (e && e.message) ? e.message : String(e);

/* Enum trong Postgres đặt tên tiếng Anh, hằng số trong file này đặt tên tiếng
   Việt. Dịch ở đây thay vì đổi một trong hai, vì đổi enum thì phải chạm dữ liệu
   đã có, còn đổi khoá trong file này thì phải sửa khắp phần giao diện. */
const WT_IN = { strategic: 'chien_luoc', routine: 'van_hanh', adhoc: 'phat_sinh', support: 'ho_tro' };
const DELAY_IN = {
  est_wrong: 'uoc_luong_sai', ext_dep: 'phu_thuoc_ben_ngoai', no_resource: 'thieu_nguon_luc',
  no_input: 'thieu_thong_tin', wait_approval: 'cho_phe_duyet', scope_change: 'doi_uu_tien'
};
const flip = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));
const WT_OUT = flip(WT_IN), DELAY_OUT = flip(DELAY_IN);

const COL_VI = {
  status: 'trạng thái', progress: 'tiến độ', due_date: 'hạn', title: 'tên việc',
  pic_id: 'đầu mối', actual_hours: 'giờ thực tế', estimate_hours: 'giờ ước lượng',
  blocked_reason: 'lý do bị chặn', delay_tag: 'nguyên nhân trễ', description: 'mô tả',
  done_date: 'ngày xong', started_date: 'ngày bắt đầu', deleted: 'xoá việc',
  code: 'mã việc', baseline_due_date: 'hạn gốc', due_changes: 'số lần dời hạn',
  reopen_count: 'số lần mở lại', objective_id: 'nội dung kế hoạch',
  work_type: 'loại việc', is_important: 'quan trọng', is_urgent: 'khẩn',
  recur: 'chu kỳ', recur_group: 'chuỗi định kỳ'
};

/* Danh sách cột dùng cho MỌI truy vấn tasks — kể cả select sau khi ghi, để dòng
   trả về luôn đủ trường cho mapTask(). Một chỗ khai báo, không lệch được. */
const TASK_COLS = 'id, code, dept_id, title, description, status, pic_id, coordinators, objective_id, work_type, is_important, is_urgent, start_date, due_date, baseline_due_date, started_date, done_date, progress, estimate_hours, actual_hours, depends_on, due_changes, reopen_count, blocked_reason, blocked_since, delay_tag, deleted, created_at, recur, recur_group';
const PERSON_COLS = 'id, user_id, dept_id, username, email, full_name, job_title, perm, team, wip_limit, weekly_cap, active';
const OBJ_COLS = 'id, dept_id, name, fiscal_year, owner_id';

const num = v => (v === null || v === undefined ? null : Number(v));

/* --- DB → hình dạng trong app --- */
function mapTask(t, order) {
  return {
    schema_version: 1, deleted: !!t.deleted,
    id: t.id, code: t.code, dept: t.dept_id, title: t.title, desc: t.description || '',
    pic: t.pic_id, coord: t.coordinators || '',
    obj: t.objective_id, type: WT_IN[t.work_type] || 'van_hanh',
    imp: !!t.is_important, urg: !!t.is_urgent,
    status: t.status,
    start: t.start_date, due: t.due_date, baseDue: t.baseline_due_date,
    started: t.started_date, done: t.done_date,
    progress: t.progress ?? 0, est: num(t.estimate_hours), act: num(t.actual_hours),
    dep: t.depends_on || [],
    blockedReason: t.blocked_reason, blockedSince: t.blocked_since,
    delayTag: t.delay_tag ? (DELAY_IN[t.delay_tag] || null) : null,
    reopen: t.reopen_count ?? 0, dueChanges: t.due_changes ?? 0,
    recur: t.recur || null, recurGroup: t.recur_group || null,
    createdAt: (t.created_at || '').slice(0, 10) || null,
    order: order === undefined ? 0 : order
  };
}
const mapPerson = p => ({
  id: p.id, name: p.full_name, role: p.job_title, team: p.team,
  wip: p.wip_limit, cap: p.weekly_cap, perm: p.perm,
  dept: p.dept_id, block: (DEPT[p.dept_id] || {}).block || null,
  username: p.username, email: p.email, userId: p.user_id, active: p.active
});
const mapObj = o => ({ id: o.id, name: o.name, owner: o.owner_id, quarter: o.fiscal_year, dept: o.dept_id });

/* --- app → cột DB. Cố ý KHÔNG gửi mấy cột do trigger làm chủ
   (done_date, due_changes, reopen_count, baseline_due_date sau lần đầu):
   gửi lên cũng bị trigger ghi đè, mà nhân viên gửi còn bị guard chặn thẳng. --- */
const taskToRow = t => ({
  title: t.title,
  description: t.desc || null,
  status: t.status,
  pic_id: t.pic || null,
  coordinators: t.coord || null,
  objective_id: t.obj || null,
  work_type: WT_OUT[t.type] || 'routine',
  is_important: !!t.imp,
  is_urgent: !!t.urg,
  start_date: t.start || null,
  due_date: t.due || null,
  progress: t.progress ?? 0,
  estimate_hours: t.est,
  actual_hours: t.act,
  depends_on: t.dep || [],
  blocked_reason: t.blockedReason || null,
  blocked_since: t.blockedSince || null,
  delay_tag: t.delayTag ? (DELAY_OUT[t.delayTag] || null) : null,
  recur: t.recur || null,
  /* Chuỗi định kỳ. Khai chu kỳ lần đầu thì cấp mã ngay tại đây — đó là lúc một
     chuỗi ra đời. Không có mã thì goiYDinhKy() không gom được các kỳ lại, và
     chu kỳ khai xong sẽ không bao giờ gợi ý gì.
     Tắt chu kỳ thì GIỮ LẠI mã, không xoá: mã đó là thứ cho biết dòng này thuộc
     chuỗi nào, và goiYDinhKy() cần nó để thấy "kỳ mới nhất đã tắt → dừng". */
  recur_group: t.recurGroup || (t.recur ? newGroupId() : null)
});

async function loadFromDb() {
  const q = async (table, cols, order) => {
    let sel = sb.from(table).select(cols);
    if (order) sel = sel.order(order);
    const { data, error } = await sel;
    if (error) throw new Error(`đọc bảng "${table}" thất bại — ${error.message}`);
    return data || [];
  };

  const [bl, dp, pe, ob, ts] = await Promise.all([
    q('blocks', 'id, name'),
    q('departments', 'id, name, block_id'),
    q('people', PERSON_COLS, 'full_name'),
    q('objectives', OBJ_COLS, 'name'),
    q('tasks', TASK_COLS, 'code')
  ]);

  /* Phòng ban và khối lấy từ DB, không có hằng số cứng nào trong file nữa. */
  Object.keys(BLOCK).forEach(k => delete BLOCK[k]);
  bl.forEach(b => { BLOCK[b.id] = { name: b.name }; });
  Object.keys(DEPT).forEach(k => delete DEPT[k]);
  dp.forEach(d => { DEPT[d.id] = { name: d.name, block: d.block_id }; });

  people = pe.map(mapPerson);
  objectives = ob.map(mapObj);
  tasks = ts.map((t, i) => mapTask(t, i));

  await loadActivityFromDb();

  log(`Đọc từ Postgres: ${tasks.length} việc, ${people.length} nhân sự, ${objectives.length} nội dung kế hoạch, ${Object.keys(DEPT).length} phòng.`, 'ok');
}

/* =========================================================================
   GHI VỀ POSTGRES
   ========================================================================= */

/* Thao tác ghi hỏng thì màn hình KHÔNG được giữ lại thay đổi — nếu không, người
   dùng nhìn thấy một con số mà database không có. Đọc lại toàn bộ rồi vẽ lại. */
async function writeFailed(what, err) {
  toast(`${what} thất bại: ${errText(err)}`, 'err');
  log(`GHI HỎNG — ${what}: ${errText(err)}. Đang đọc lại dữ liệu từ Postgres để màn hình khớp database.`, 'err');
  try { await loadFromDb(); fillSelects(); renderAll(); }
  catch (e2) { log('Đọc lại cũng hỏng: ' + errText(e2) + ' — bấm F5.', 'err'); }
}

/* Mã việc kế tiếp trong phòng: T-001, T-002… Tính từ dữ liệu đang có nên hai
   người tạo cùng lúc có thể trùng — lúc đó unique index theo phòng sẽ chặn, và
   syncTask() thử lại một lần với số mới. */
function nextTaskCode() {
  const n = tasks.reduce((m, t) => {
    const k = /^T-(\d+)$/.exec(t.code || '');
    return k ? Math.max(m, parseInt(k[1], 10)) : m;
  }, 0);
  return 'T-' + String(n + 1).padStart(3, '0');
}

/* Chỉ những cột THỰC SỰ đổi. Quan trọng chứ không phải tối ưu vặt: guard_employee_fields()
   trong Postgres so from/to từng cột, nên gửi trọn 20 cột lên sẽ biến một lần nhân viên cập
   nhật tiến độ thành "nhân viên sửa cột khoá" nếu có cột nào round-trip không khớp bit (ví dụ
   coordinators rỗng '' đi về thành null). Gửi đúng cái đã đổi thì không có cửa cho chuyện đó. */
function diffRow(before, after) {
  const d = {};
  Object.keys(after).forEach(k => {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) d[k] = after[k];
  });
  return d;
}

/* Gửi một việc lên DB rồi thay dòng trong bộ nhớ bằng dòng DB trả về.
   isNew = true → insert cả dòng; ngược lại chỉ update những cột trong `row`. */
async function syncTask(t, isNew, row) {
  if (row === undefined) row = taskToRow(t);
  let data, error;

  if (isNew) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const code = nextTaskCode();
      ({ data, error } = await sb.from('tasks')
        .insert({ ...row, code, dept_id: session.dept, baseline_due_date: t.due || null })
        .select(TASK_COLS).single());
      if (!error) break;
      if (error.code !== '23505') break;          // trùng khoá duy nhất → thử mã kế tiếp
      log(`Mã việc ${code} vừa bị người khác dùng — thử mã kế tiếp.`, 'warn');
      await loadFromDb();
    }
  } else {
    /* Không đổi gì thì đừng gọi database. Gửi một update rỗng chỉ làm trigger chạy
       không công và đẻ ra một dòng task_events vô nghĩa. */
    if (!Object.keys(row).length) return taskOf(t.id) || t;
    ({ data, error } = await sb.from('tasks').update(row).eq('id', t.id).select(TASK_COLS).single());
  }

  if (error) throw new Error(error.message);
  if (!data)  throw new Error('bạn không có quyền thực hiện thao tác này.');

  /* Dòng DB trả về đã qua trigger: nó mới là sự thật về done_date, due_changes,
     reopen_count, progress và baseline_due_date. Ghi đè bản trong bộ nhớ. */
  const i = tasks.findIndex(x => x.id === t.id);
  const mapped = mapTask(data, i >= 0 ? tasks[i].order : tasks.length);
  if (i >= 0) tasks[i] = mapped; else tasks.push(mapped);
  return mapped;
}

/* Nhật ký hoạt động thật, lấy từ bảng task_events do trigger ghi.
   Hỏng ở đây không được làm hỏng cả lần đăng nhập — cùng lắm là bảng trống. */
async function loadActivityFromDb() {
  activity = [];
  try {
    const { data, error } = await sb.from('task_events')
      .select('actor_id, action, changes, at, tasks!inner(code)')
      .order('at', { ascending: false }).limit(40);
    if (error) throw new Error(error.message);
    activity = (data || []).map(e => {
      const cols = Object.keys(e.changes || {});
      const verb = e.action === 'insert'
        ? 'tạo việc'
        : 'sửa ' + (cols.length
            ? cols.slice(0, 3).map(c => COL_VI[c] || c).join(', ') + (cols.length > 3 ? `, +${cols.length - 3} cột` : '')
            : 'việc');
      return { who: e.actor_id, verb, what: (e.tasks || {}).code || '?', at: new Date(e.at) };
    });
  } catch (err) {
    log('Không đọc được nhật ký hoạt động: ' + err.message, 'warn');
  }
}

/* =========================================================================
   SỰ KIỆN TOÀN CỤC
   ========================================================================= */
const GO_VIEW = { late: 'table', kanban: 'kanban', table: 'table', obj: 'obj', gantt: 'gantt' };

document.addEventListener('click', e => {
  const nav = e.target.closest('#nav button[data-v]');
  if (nav) { setView(nav.dataset.v); return; }

  const tab = e.target.closest('#tabs button');
  if (tab) {
    const k = tab.dataset.tab;
    if (k === 'mine') { $('#fPic').value = ME; $('#fOpen').checked = true; $('#fLate').checked = false; }
    setView(TAB_VIEW[k], k);
    return;
  }

  const stf = e.target.closest('[data-stfilter]');
  if (stf) {
    $('#fStatus').value = stf.dataset.stfilter; $('#fOpen').checked = false;
    $('#fLate').checked = false; $('#fPic').value = ''; $('#fQ').value = '';
    setView('table'); log(`Lọc bảng việc theo trạng thái: ${STATUS[stf.dataset.stfilter].label}`);
    return;
  }

  const go = e.target.closest('[data-go]');
  if (go) {
    if (go.dataset.go === 'late') { $('#fLate').checked = true; $('#fOpen').checked = true; $('#fPic').value = ''; }
    setView(GO_VIEW[go.dataset.go] || 'table');
    return;
  }

  const pd = e.target.closest('[data-pdel]');
  if (pd) { delPerson(pd.dataset.pdel); return; }
  const od = e.target.closest('[data-odel]');
  if (od) { delObj(od.dataset.odel); return; }

  if (e.target.closest('[data-cfm-no]')) { closeCfm(); return; }
  if (e.target.closest('[data-close]')) { closeModal(true); return; }

  const th = e.target.closest('#tblTasks th[data-sort]');
  if (th) { const k = th.dataset.sort; if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = 1; } renderTable(); return; }

  const op = e.target.closest('[data-open]');
  if (op && !e.target.closest('select')) { openModal(op.dataset.open); return; }
});

/* ---- Chuông nhắc việc ----
   Dùng capture để chạy TRƯỚC bộ xử lý click chung ở trên: trong panel có thẻ
   .alert mang data-alert, mà bộ kia lại bắt [data-open] — để lọt xuống đó là
   hành vi chồng chéo khó lần. */
document.addEventListener('click', e => {
  if (e.target.closest('#btnBell')) { e.stopPropagation(); toggleBell(); return; }

  /* Dòng gợi ý định kỳ: mở biểu mẫu tạo việc, không mở card chỉ-xem. Phải đứng
     TRƯỚC [data-alert] trong chuỗi kiểm, dù hai thuộc tính không bao giờ cùng
     xuất hiện — đặt sai thứ tự là lỗi âm thầm nếu sau này có dòng mang cả hai. */
  const ks = e.target.closest('[data-kysau]');
  if (ks) { e.stopPropagation(); moKySau(ks.dataset.kysau); return; }

  const dong = e.target.closest('[data-alert]');
  if (dong) {
    e.stopPropagation();
    openSide(dong.dataset.alert);   // card gọn, mở SONG SONG, không che tab đang xem
    toggleBell(false);
    return;
  }

  const them = e.target.closest('[data-bellmore]');
  if (them) {
    e.stopPropagation();
    /* Danh sách dài thì đọc ở Bảng việc, không nhồi vào popup. Lọc sẵn về việc
       của mình, và nếu là nhóm quá hạn thì bật luôn ô "chỉ việc trễ hạn". */
    $('#fPic').value = ME; $('#fOpen').checked = true;
    $('#fLate').checked = them.dataset.bellmore === 'do';
    toggleBell(false);
    setView('table');
    return;
  }

  /* Bấm ra ngoài thì đóng panel. Card gọn thì KHÔNG tự đóng — nó là chỗ để vừa
     đọc vừa làm việc khác, đóng lén là mất chỗ đang xem. */
  if (bellOpen && !e.target.closest('#bellPanel')) toggleBell(false);
}, true);

document.addEventListener('change', e => {
  if (e.target.matches('[data-pf], [data-of]')) editMaster(e.target);
});

/* nhớ nội dung kế hoạch nào đang mở, để vẽ lại không bị gập hết */
document.addEventListener('toggle', e => {
  const pl = e.target.closest && e.target.closest('[data-pl]');
  if (!pl) return;
  if (pl.open) planOpen.add(pl.dataset.pl); else planOpen.delete(pl.dataset.pl);
}, true);

document.addEventListener('keydown', e => {
  /* chưa đăng nhập thì mọi phím tắt của app đều vô nghĩa — chỉ còn Enter = đăng nhập */
  if ($('#login').classList.contains('on')) {
    if (e.key === 'Enter') { e.preventDefault(); doLogin(); }
    return;
  }
  /* hộp xác nhận nằm trên cùng: nuốt trọn phím trước khi tới modal */
  if ($('#cfm').classList.contains('on')) {
    if (e.key === 'Escape') { e.preventDefault(); closeCfm(); }
    else if (e.key === 'Enter') { e.preventDefault(); acceptCfm(); }
    return;
  }
  const open = $('#modal').classList.contains('on');
  /* Escape gỡ từng lớp một, từ trên xuống: panel chuông → card gọn → hộp sửa.
     Đóng hết cùng lúc thì người ta mất luôn cái đang đọc mà không định đóng. */
  if (e.key === 'Escape') {
    if (bellOpen) { toggleBell(false); return; }
    if (open) { closeModal(true); return; }
    if (sideId) { closeSide(); return; }
    return;
  }
  if (open && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveModal(); return; }
  if (open && e.key === 'Enter' && e.target.id === 'mTitle') { e.preventDefault(); saveModal(); return; }
  if (open) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#navSearch').focus(); return; }
  if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); newTask(); return; }
  if (e.key === 'Enter' || e.key === ' ') {
    const op = e.target.closest && e.target.closest('[data-open][tabindex]');
    if (op) { e.preventDefault(); openModal(op.dataset.open); }
  }
});


function wire() {
  $('#mSave').addEventListener('click', saveModal);
  $('#cfmYes').addEventListener('click', acceptCfm);
  $('#mMoreWrap').addEventListener('click', () => { mMore = !mMore; $('#mMore').classList.toggle('on', mMore); });
  $('#btnNew').addEventListener('click', newTask);
  $('#btnLog').addEventListener('click', () => $('#log').classList.toggle('on'));
  $('#btnTeam').addEventListener('click', () => toast(
    `Đang xem phòng của bạn. Database có ${Object.keys(DEPT).length} phòng; chuyển phòng ngay trên màn hình thì chưa làm.`, 'warn'));
  $('#btnReset').addEventListener('click', async () => {
    try {
      await loadFromDb();
      /* Đọc lại cũng đọc lại bảng nhân sự → vai trò của mình có thể đã bị trưởng
         khối đổi, hoặc tài khoản đã bị xoá. Đồng bộ phiên theo dữ liệu vừa đọc,
         không còn thì đá về màn đăng nhập thay vì để phiên trỏ vào khoảng không. */
      const me = personOf(ME);
      if (!me) { toast('Hồ sơ nhân sự của bạn không còn trong database.', 'err'); logout(); return; }
      session = { ...session, perm: me.perm, dept: me.dept, block: me.block };
      fillSelects(); renderAll();
      toast('Đã cập nhật dữ liệu mới nhất.', 'ok');
    } catch (err) {
      toast('Đọc lại thất bại: ' + errText(err), 'err');
    }
  });
  $('#navSearch').addEventListener('input', e => {
    const q = e.target.value.trim();
    if (!q) return;
    $('#fQ').value = q; $('#fOpen').checked = false;
    if (view !== 'table') setView('table'); else renderTable();
  });
  ['#fQ', '#fPic', '#fStatus', '#fObj', '#fGroup', '#fLate', '#fOpen'].forEach(s => {
    $(s).addEventListener('input', renderTable); $(s).addEventListener('change', renderTable);
  });
  ['#gZoom', '#gObj', '#gPic', '#gCrit', '#gBase', '#gDep'].forEach(s => $(s).addEventListener('change', renderGantt));
  $('#kPic').addEventListener('change', renderKanban);
  $('#ePic').addEventListener('change', () => renderEisen(computeMetrics()));
  $('#actRange').addEventListener('change', () => renderDash(computeMetrics()));
  $('#dPic').addEventListener('change', e => {
    dashPic = e.target.value;
    renderDash(computeMetrics());
  });
  $('#btnLogin').addEventListener('click', doLogin);
  $('#btnLogout').addEventListener('click', logout);
  $('#btnAddPerson').addEventListener('click', addPerson);
  $('#btnAddObj').addEventListener('click', addObj);
  $('#btnCsvTable').addEventListener('click', () => downloadCsv('TaskBoard_bang_viec', csvTasks(filteredTasks())));
  $('#btnCsvAll').addEventListener('click', () => downloadCsv('TaskBoard_toan_bo_viec', csvTasks(liveTasks())));
  setInterval(() => { if (view === 'dash') renderActivity(); }, 60000);   // làm tươi "x phút trước"
}

/* Không vào được app thì nói rõ vì sao và phải làm gì — khoá luôn nút Đăng nhập
   để không ai gõ mật khẩu vào một màn hình chắc chắn không nhận. */
function deadEnd(html) {
  /* Khung .warn mặc định rỗng và ẩn; chỉ hiện khi có chuyện thật sự hỏng. */
  $('#login .warn').hidden = false;
  $('#login .warn').innerHTML = html;
  $('#login .warn').style.cssText = 'border-top:3px solid #8a1538';
  $('#btnLogin').disabled = true;
  $('#luser').disabled = true; $('#lpw').disabled = true;
  $('#shell').hidden = true;
  $('#login').classList.add('on');
}

/* --- khởi động --- */
(async function init() {
  wire();
  fillSelects();                    // mọi mảng còn rỗng; dữ liệu về sau khi đăng nhập

  if (!CFG) {
    log('Thiếu config.js — không có địa chỉ Supabase để nối.', 'err');
    deadEnd('<b>Thiếu cấu hình.</b> Chưa có <code>config.js</code> cạnh <code>index.html</code>, ' +
      'nên app không biết nối tới database nào. Copy <code>config.example.js</code> thành ' +
      '<code>config.js</code>, điền <code>url</code> và <code>anonKey</code> (Supabase → Project ' +
      'Settings → API) rồi mở lại trang.');
    return;
  }

  /* Thư viện đã được thẻ <script> ở trên nạp xong trước khi đoạn này chạy, nên
     không còn chờ mạng, không còn phụ thuộc CDN nào. Thiếu nó chỉ có thể là do
     file vendor/supabase-js.js không tới được — nói thẳng ra như vậy. */
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    log('Không nạp được vendor/supabase-js.js.', 'err');
    deadEnd('<b>Thiếu thư viện Supabase.</b> Không nạp được <code>vendor/supabase-js.js</code>. ' +
      'Nếu đang mở bằng <code>file://</code> (double-click thẳng vào index.html) thì dùng ' +
      '<code>start.cmd</code> để trang chạy trên <code>http://localhost</code>. Nếu là bản đã ' +
      'deploy thì thư mục <code>vendor/</code> chưa được đưa lên — kiểm mảng <code>COPY</code> ' +
      'trong <code>build.js</code>.');
    return;
  }

  try {
    sb = window.supabase.createClient(CFG.url, CFG.anonKey, {
      /* Phiên KHÔNG lưu lại: tải lại trang là phải đăng nhập lần nữa. Cố ý không
         dùng localStorage để không có token nào nằm lại trên máy dùng chung. */
      auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false }
    });
    log(`Khởi động — nối tới ${CFG.url}. Ngày hệ thống: ${TODAY}.`, 'ok');
    showLogin();
  } catch (err) {
    log('Không dựng được client Supabase: ' + errText(err), 'err');
    deadEnd('<b>Không dựng được client Supabase.</b> Thư viện nạp được nhưng <code>createClient</code> ' +
      'ném lỗi — thường là <code>url</code> trong <code>config.js</code> sai định dạng. Chi tiết nằm ' +
      'trong Console (F12).');
  }
})();
