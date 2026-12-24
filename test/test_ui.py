# -*- coding: utf-8 -*-
"""Kiem thu TaskBoard bang Chromium that (Playwright).

Chay: python test_taskboard.py <duong_dan_thu_muc_TaskBoard>
Khong can Supabase that: cac phep thu nap du lieu gia DUNG HINH DANG PostgREST
vao trang roi goi thang cac ham vua sua.
"""
import json
import os
import re
import shutil
import sys
import threading
import functools
import http.server
import socketserver

from playwright.sync_api import sync_playwright

#  Ten cac phep thu co dau tieng Viet. Console Windows mac dinh la cp1252 nen
#  print() se nem UnicodeEncodeError GIUA CHUNG bo kiem thu, va bao cao cuoi cung
#  khong bao gio in ra -- tuc la bo kiem thu tu lam minh hong. Ep utf-8 ngay tu
#  dau de chay bang test.cmd, bash hay PowerShell deu ra cung mot ket qua.
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = os.path.abspath(sys.argv[1])
PORT = 8791
BASE = f"http://127.0.0.1:{PORT}"

passed, failed = [], []


def check(name, cond, detail=""):
    (passed if cond else failed).append(name)
    print(("  PASS  " if cond else "  FAIL  ") + name + (("   -> " + str(detail)) if detail and not cond else ""))


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


# ---- du lieu gia, dung ten cot va kieu Y HET PostgREST tra ve ----
#  Ten phong co ky tu & la CO Y, khong phai ngau nhien: neu ai do doi cho hien
#  ten phong tu textContent sang esc()+innerHTML thi nguoi dung se thay "&amp;"
#  tren man hinh. Phep thu C9c o duoi bat dung loi do.
DEPT = [{"id": "d1", "name": "Phong Quan ly & Giam sat CAQ", "block_id": "k1"}]
BLOCKS = [{"id": "k1", "name": "Khoi Nong nghiep"}]
PEOPLE = [
    {"id": "11111111-1111-4111-8111-111111111111", "user_id": "aaaa1111-1111-4111-8111-111111111111",
     "dept_id": "d1", "username": "sep", "email": "sep@vd.vn", "full_name": "Nguyen Van Sep",
     "job_title": "Giam doc khoi", "perm": "truong_khoi", "team": "Khoi",
     "wip_limit": 2, "weekly_cap": 10, "active": True},
    {"id": "22222222-2222-4222-8222-222222222222", "user_id": "bbbb2222-2222-4222-8222-222222222222",
     "dept_id": "d1", "username": "nv", "email": "nv@vd.vn", "full_name": "Tran Thi Nhan Vien",
     "job_title": "Chuyen vien", "perm": "nhan_vien", "team": "Ke hoach",
     "wip_limit": 3, "weekly_cap": 40, "active": True},
]
OBJS = [{"id": "33333333-3333-4333-8333-333333333333", "dept_id": "d1",
         "name": "Hoan tat ke hoach canh tac", "fiscal_year": "2026",
         "owner_id": PEOPLE[0]["id"]}]


def task(code, **kw):
    base = {
        "id": f"{code.lower().replace('-', '')}0000-0000-4000-8000-000000000000"[:36],
        "code": code, "dept_id": "d1", "title": "Viec " + code, "description": None,
        "status": "todo", "pic_id": PEOPLE[1]["id"], "coordinators": None,
        "objective_id": OBJS[0]["id"], "work_type": "routine",
        "is_important": False, "is_urgent": False,
        "start_date": "2026-12-10", "due_date": "2026-12-25",
        "baseline_due_date": "2026-12-25", "started_date": None, "done_date": None,
        "progress": 0, "estimate_hours": "8.0", "actual_hours": None,
        "depends_on": [], "due_changes": 0, "reopen_count": 0,
        "blocked_reason": None, "blocked_since": None, "delay_tag": None,
        "deleted": False, "created_at": "2026-12-01T03:00:00+00:00",
    }
    base.update(kw)
    return base


TASKS = [
    task("T-001", work_type="strategic", is_important=True, is_urgent=True, status="in_progress",
         started_date="2026-12-10", progress=40, actual_hours="3.5"),
    task("T-002", depends_on=["T-001"], start_date="2026-12-26", due_date="2027-01-05",
         baseline_due_date="2026-12-29", due_changes=1),
    task("T-003", status="done", done_date="2026-12-15", started_date="2026-12-05",
         progress=100, due_date="2026-12-14", baseline_due_date="2026-12-14",
         actual_hours="9.0", delay_tag="wait_approval"),
    task("T-004", status="blocked", blocked_reason="cho don vi do dac",
         blocked_since="2026-12-12", pic_id=PEOPLE[0]["id"]),
    task("T-005", work_type="support", status="review", progress=90, pic_id=PEOPLE[0]["id"]),
    task("T-006", deleted=True),
]

SEED_JS = """(d) => {
  Object.keys(BLOCK).forEach(k => delete BLOCK[k]);
  d.blocks.forEach(b => { BLOCK[b.id] = { name: b.name }; });
  Object.keys(DEPT).forEach(k => delete DEPT[k]);
  d.depts.forEach(x => { DEPT[x.id] = { name: x.name, block: x.block_id }; });
  people = d.people.map(mapPerson);
  objectives = d.objs.map(mapObj);
  tasks = d.tasks.map((t, i) => mapTask(t, i));
  activity = [];
  return { people: people.length, tasks: tasks.length, objectives: objectives.length };
}"""


def main():
    serve()
    cfg = os.path.join(ROOT, "config.js")
    had_cfg = os.path.exists(cfg)
    if had_cfg:
        shutil.move(cfg, cfg + ".bak-test")

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            run(browser, cfg)
        finally:
            browser.close()
            if os.path.exists(cfg):
                os.remove(cfg)
            if had_cfg:
                shutil.move(cfg + ".bak-test", cfg)

    print("\n" + "=" * 68)
    print(f"DAT {len(passed)} / HONG {len(failed)}")
    for f in failed:
        print("   HONG: " + f)
    sys.exit(1 if failed else 0)


def new_page(browser):
    page = browser.new_page()
    errs, missing = [], []
    page.on("console", lambda m: errs.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errs.append("[pageerror] " + str(e)))
    # Chrome ghi 404 ra Console voi cau chu chung chung, khong kem URL. Bat rieng
    # URL nao 404 de con noi duoc "chi thieu dung config.js, khong thieu gi khac".
    page.on("response", lambda r: missing.append(r.url) if r.status == 404 else None)
    return page, errs, missing


def run(browser, cfg):
    # ============ A. KHONG CO config.js ============
    print("\nA. Khong co config.js — phai bao 'Thieu cau hinh' va khoa o nhap")
    page, errs, missing = new_page(browser)
    page.goto(BASE + "/index.html", wait_until="networkidle")
    warn = page.inner_text("#login .warn")
    check("A1 bao dung nguyen nhan", "Thiếu cấu hình" in warn, warn[:90])
    check("A2 khoa o email", page.is_disabled("#luser"))
    check("A3 khoa o mat khau", page.is_disabled("#lpw"))
    check("A4 khoa nut Dang nhap", page.is_disabled("#btnLogin"))
    check("A5 man dang nhap dang hien", page.is_visible("#login .pn"))
    check("A6 khong lo app ra sau", page.get_attribute("#shell", "hidden") is not None)
    # Thieu config.js thi 404 cua chinh no la dung — day la truong hop hong.
    gone = [u for u in missing if "favicon" not in u]
    check("A7 chi thieu dung config.js, khong thieu file nao khac",
          len(gone) == 1 and gone[0].endswith("/config.js"), gone)
    real = [e for e in errs if "favicon" not in e and "404" not in e]
    check("A8 ngoai dong 404 do, Console khong co loi nao", not real, real)
    check("A9 khong co loi JS (pageerror)", not [e for e in errs if "pageerror" in e],
          [e for e in errs if "pageerror" in e])
    page.close()

    # ============ B. CO config.js ============
    print("\nB. Co config.js — script phai chay tron, nap duoc supabase-js")
    with open(cfg, "w", encoding="utf-8") as f:
        f.write("window.TASKBOARD_CONFIG={url:'https://khong-co-that-0000.supabase.co',anonKey:'eyJhbGciOiJIUzI1NiJ9.e30.x'};\n")
    page, errs, missing = new_page(browser)
    page.goto(BASE + "/index.html", wait_until="networkidle")
    page.wait_for_function("typeof sb !== 'undefined' && sb !== null", timeout=25000)
    check("B1 tao duoc client Supabase", page.evaluate("!!(sb && sb.auth)"))
    check("B2 o nhap mo khoa", not page.is_disabled("#luser") and not page.is_disabled("#btnLogin"))
    check("B3 nhan la Email cong ty", "Email" in page.inner_text('label[for="luser"]'))
    check("B4 khong con khoi tai khoan demo", page.locator("#loginDemo").count() == 0)
    check("B5 khong con DEMO_PW", page.evaluate("typeof DEMO_PW === 'undefined'"))
    check("B6 khong con loadSeed", page.evaluate("typeof loadSeed === 'undefined'"))
    page.click("#btnLogin")
    check("B7 bo trong -> bao nhap du", "Nhập đủ email" in page.inner_text("#errLogin"),
          page.inner_text("#errLogin"))
    #  Khung .warn chi duoc hien khi app THAT SU hong (deadEnd). Luc binh thuong
    #  no phai rong va an -- do la cho bao hong, khong phai cho giai thich ky thuat.
    check("B9 khung canh bao rong va an luc binh thuong",
          page.evaluate("""() => {
              const w = document.querySelector('#login .warn');
              return !!w && w.hidden && w.textContent.trim() === '';
          }"""))
    check("B10 phu de dung ten khoi",
          "Khối Cây Ăn Quả" in page.inner_text("#login .brand small"),
          page.inner_text("#login .brand small"))
    real = [e for e in errs if "favicon" not in e]
    check("B8 Console sach", not real, real)

    # ============ C. NAP DU LIEU HINH DANG POSTGREST ============
    print("\nC. Nap du lieu dung hinh dang PostgREST roi ve 7 man hinh")
    got = page.evaluate(SEED_JS, {"blocks": BLOCKS, "depts": DEPT, "people": PEOPLE,
                                  "objs": OBJS, "tasks": TASKS})
    check("C1 mapPerson/mapObj/mapTask chay duoc", got == {"people": 2, "tasks": 6, "objectives": 1}, got)

    t1 = page.evaluate("JSON.parse(JSON.stringify(taskOfCode('T-001')))")
    check("C2 id la uuid, code la T-001", t1["id"] != t1["code"] and t1["code"] == "T-001", t1["code"])
    check("C3 work_type strategic -> chien_luoc", t1["type"] == "chien_luoc", t1["type"])
    check("C4 so gio ve dang so, khong phai chuoi",
          isinstance(t1["est"], (int, float)) and t1["est"] == 8.0, repr(t1["est"]))
    t5 = page.evaluate("JSON.parse(JSON.stringify(taskOfCode('T-005')))")
    check("C5 work_type support -> ho_tro co nhan hien thi",
          t5["type"] == "ho_tro" and page.evaluate("!!WORK_TYPE['ho_tro']"), t5["type"])
    t3 = page.evaluate("JSON.parse(JSON.stringify(taskOfCode('T-003')))")
    check("C6 delay_tag wait_approval -> cho_phe_duyet", t3["delayTag"] == "cho_phe_duyet", t3["delayTag"])
    check("C7 chua dang nhap thi KHONG thay viec nao", page.evaluate("liveTasks().length === 0"),
          page.evaluate("liveTasks().length"))

    page.evaluate("enterApp(people.find(p => p.perm === 'truong_khoi'))")
    check("C8 vao duoc app", page.evaluate("$('#shell').hidden === false"))
    check("C8b viec deleted van nap nhung bi loc khoi liveTasks",
          page.evaluate("tasks.length === 6 && liveTasks().length === 5"),
          page.evaluate("liveTasks().length"))
    check("C9 ten phong lay tu database, bo chu 'Phong' dau",
          page.inner_text("#btnTeam .txt b").strip() == "Quan ly & Giam sat CAQ",
          page.inner_text("#btnTeam .txt b"))
    #  O vuong canh ten phong phai la chu cai dau cua CHINH phong do, khong phai
    #  chu cung "T" nhu truoc. Logo CAQ da nam ngay tren no roi.
    check("C9b o vuong canh ten phong lay chu cai dau cua phong",
          page.inner_text("#btnTeam .logo").strip() == "Q",
          page.inner_text("#btnTeam .logo"))
    #  Ky tu & phai HIEN RA dung la "&". Neu ten phong bi cho qua esc() roi do vao
    #  innerHTML thi nguoi dung doc thay chuoi "&amp;" trong CHU, va day la cach
    #  duy nhat bat duoc loi do: phai do inner_text. Do inner_html la vo nghia --
    #  trinh duyet luon escape & thanh &amp; khi tuan tu hoa HTML, nen phep thu
    #  kieu do khong bao gio dat du app dung hay sai.
    chu_phong = page.inner_text("#btnTeam .txt b")
    check("C9c ky tu & trong ten phong hien dung, khong thanh &amp;",
          "&amp;" not in chu_phong and "&" in chu_phong, chu_phong)
    check("C10 the trang thai lay tu database",
          "Khoi Nong nghiep" in page.inner_text("#statusPill"), page.inner_text("#statusPill"))

    for v in ["dash", "table", "kanban", "gantt", "eisen", "obj", "settings"]:
        errs.clear()
        page.evaluate(f"setView('{v}')")
        page.wait_for_timeout(120)
        bad = [e for e in errs if "favicon" not in e]
        check(f"C11 man '{v}' ve duoc khong loi", not bad, bad)

    check("C12 Gantt ve duoc mui ten phu thuoc theo MA viec",
          page.evaluate("setView('gantt'); $('#gDep').checked = true; renderGantt(); "
                        "$('#gwrap').innerHTML.includes('polyline')"))
    check("C13 duong gang tinh theo code, khong vo",
          page.evaluate("JSON.stringify([...criticalPath(ganttTasks())])").find("T-") >= 0,
          page.evaluate("JSON.stringify([...criticalPath(ganttTasks())])"))

    # ============ D. DUONG GHI: diffRow / taskToRow / nextTaskCode ============
    print("\nD. Duong ghi — chi gui cot that su doi")
    check("D1 khong doi gi -> diff rong",
          page.evaluate("Object.keys(diffRow(taskToRow(taskOfCode('T-001')), "
                        "taskToRow(taskOfCode('T-001')))).length === 0"))
    d = page.evaluate("""() => {
      const t = taskOfCode('T-001');
      const before = taskToRow(t);
      t.progress = 75;
      return diffRow(before, taskToRow(t));
    }""")
    check("D2 doi tien do -> chi gui progress", list(d.keys()) == ["progress"] and d["progress"] == 75, d)
    d2 = page.evaluate("""() => {
      const t = taskOfCode('T-004');
      const before = taskToRow(t);
      t.blockedReason = null; t.blockedSince = null; t.status = 'todo';
      return diffRow(before, taskToRow(t));
    }""")
    check("D3 bo chan -> gui dung 3 cot nhan vien duoc phep",
          sorted(d2.keys()) == ["blocked_reason", "blocked_since", "status"], d2)
    rt = page.evaluate("""() => {
      const t = taskOfCode('T-002');
      const row = taskToRow(t);
      return { coordinators: row.coordinators, depends_on: row.depends_on,
               work_type: row.work_type, keys: Object.keys(row) };
    }""")
    check("D4 coordinators rong -> null, khong phai chuoi rong", rt["coordinators"] is None, rt["coordinators"])
    check("D5 depends_on giu nguyen mang ma viec", rt["depends_on"] == ["T-001"], rt["depends_on"])
    check("D6 KHONG gui cot do trigger lam chu",
          not ({"done_date", "due_changes", "reopen_count", "baseline_due_date",
                "started_date", "updated_at", "code", "id"} & set(rt["keys"])),
          [k for k in rt["keys"] if k in ("done_date", "due_changes", "reopen_count",
                                          "baseline_due_date", "started_date", "code", "id")])
    check("D7 nextTaskCode noi tiep mã lớn nhất", page.evaluate("nextTaskCode()") == "T-007",
          page.evaluate("nextTaskCode()"))
    check("D8 ma viec moi la T-00x, khong phai chuoi rac",
          page.evaluate("blankTask().code") == "T-007", page.evaluate("blankTask().code"))
    check("D9 id nhap khong dung nham lam ma viec",
          page.evaluate("blankTask().id").startswith("nhap-"), page.evaluate("blankTask().id"))

    # ============ E. QUYEN TREN GIAO DIEN ============
    print("\nE. Quyen tren giao dien (lop hien thi, hang rao that van la RLS)")
    page.evaluate("enterApp(people.find(p => p.perm === 'nhan_vien'))")
    check("E1 nhan vien khong vao duoc Cai dat",
          page.evaluate("setView('settings'); view") == "dash", page.evaluate("view"))
    check("E2 nhan vien khong sua duoc cot khoa o giao dien",
          page.evaluate("canEditField(taskOfCode('T-001'), 'due') === false"))
    check("E3 nhan vien sua duoc tien do viec minh phu trach",
          page.evaluate("canEditField(taskOfCode('T-001'), 'progress') === true"))
    check("E4 nhan vien khong sua duoc viec nguoi khac",
          page.evaluate("canEditTask(taskOfCode('T-004')) === false"))
    errs.clear()
    page.evaluate("enterApp(people.find(p => p.perm === 'truong_khoi')); renderAll()")
    page.wait_for_timeout(150)
    bad = [e for e in errs if "favicon" not in e]
    check("E5 doi vai tro, ve lai toan bo khong loi", not bad, bad)

    # ============ F. GHI HONG THI PHAI NOI ============
    print("\nF. Ghi hong -> doc lai, khong giu thay doi tren man hinh")
    res = page.evaluate("""async () => {
      const calls = [];
      const old = sb.from;
      sb.from = (tbl) => { calls.push(tbl); throw new Error('gia lap mat mang'); };
      let threw = false;
      try { await syncTask(taskOfCode('T-001'), false, { progress: 1 }); }
      catch (e) { threw = true; }
      sb.from = old;
      return { threw, calls };
    }""")
    check("F1 syncTask nem loi ra ngoai de nguoi goi xu ly", res["threw"] is True, res)
    check("F2 syncTask co goi dung bang tasks", res["calls"] == ["tasks"], res["calls"])

    real = [e for e in errs if "favicon" not in e]
    check("F3 khong co promise vo nao", not real, real)

    # ============ G. CARD CONG VIEC: phu thuoc chon theo TEN ============
    print("\nG. Card cong viec — phu thuoc chon theo ten, ten viec phai duy nhat")
    page.evaluate("enterApp(people.find(p => p.perm === 'truong_khoi'))")
    #  Mo card cua T-002. Trong du lieu gia T-002 dang phu thuoc T-001.
    page.evaluate("openModal(taskOfCode('T-002').id, false); mDetail = true;"
                  "$('#mDetailBox').style.display = '';")
    check("G1 o go ma viec cu da bi bo han", page.evaluate("!document.querySelector('#mDep')"))
    check("G2 co dropdown chon viec", page.evaluate("!!document.querySelector('#mDepAdd')"))

    opt = page.evaluate("""() => [...document.querySelectorAll('#mDepAdd option')]
          .filter(o => o.value).map(o => ({ v: o.value, t: o.textContent.trim() }))""")
    #  Day la trong tam cua yeu cau: nguoi dung DOC thay ten, nhung cai luu xuong
    #  database van la MA viec. Doi hai dieu nay cung luc.
    check("G3 dropdown hien TEN viec, khong hien ma",
          all(o["t"].startswith("Viec T-") for o in opt) and all("T-" == o["v"][:2] for o in opt), opt)
    check("G4 gia tri gui di van la MA viec",
          all(re.match(r"^T-\d{3}$", o["v"]) for o in opt), opt)
    ma = [o["v"] for o in opt]
    check("G5 khong tu chon chinh minh", "T-002" not in ma, ma)
    check("G6 viec da chon roi thi khong hien lai trong dropdown", "T-001" not in ma, ma)
    check("G7 viec da xoa mem khong lot vao danh sach", "T-006" not in ma, ma)

    chip = page.evaluate("""() => [...document.querySelectorAll('#mDepChips .depchip')]
          .map(c => c.textContent.replace('×','').trim())""")
    check("G8 the da chon hien TEN cua viec, khong hien ma",
          chip == ["Viec T-001"], chip)

    #  Them mot phu thuoc qua dung duong nguoi dung di: doi gia tri select roi
    #  ban su kien 'change'. Goi thang ham noi bo thi khong chung minh duoc gi.
    page.evaluate("""() => { const s = document.querySelector('#mDepAdd');
        s.value = 'T-003'; s.dispatchEvent(new Event('change', { bubbles: true })); }""")
    check("G9 chon them mot viec -> vao danh sach, luu bang ma",
          page.evaluate("JSON.stringify(mDepSel)") == '["T-001","T-003"]',
          page.evaluate("JSON.stringify(mDepSel)"))
    chip2 = page.evaluate("""() => [...document.querySelectorAll('#mDepChips .depchip')]
          .map(c => c.textContent.replace('×','').trim())""")
    check("G10 the moi cung hien ten", chip2 == ["Viec T-001", "Viec T-003"], chip2)

    page.evaluate("""() => document.querySelector('#mDepChips button[data-depdel="T-001"]').click()""")
    check("G11 bam × thi bo dung cai do",
          page.evaluate("JSON.stringify(mDepSel)") == '["T-003"]',
          page.evaluate("JSON.stringify(mDepSel)"))

    check("G12 nhan doi thanh 'Ke hoach', khong con 'Noi dung ke hoach'",
          page.evaluate("""() => { const p = [...document.querySelectorAll('#mBody .prop .pl')]
                .map(e => e.textContent.trim());
              return p.includes('Kế hoạch') && !p.some(x => x.includes('Nội dung kế hoạch')); }"""),
          page.evaluate("""() => [...document.querySelectorAll('#mBody .prop .pl')].map(e => e.textContent.trim())"""))
    check("G13 o Phoi hop khong con chu thich",
          page.evaluate("document.querySelector('#mCoord').getAttribute('placeholder')") in (None, ""),
          page.evaluate("document.querySelector('#mCoord').getAttribute('placeholder')"))

    #  Ten viec phai duy nhat — day la dieu kien de chon theo ten co nghia.
    check("G14 trung ten y het -> bao loi",
          bool(page.evaluate("uniqueTitleErr(taskOfCode('T-002'), 'Viec T-001')")))
    check("G15 trung ten khac HOA/thuong va thua khoang trang -> van bao loi",
          bool(page.evaluate("uniqueTitleErr(taskOfCode('T-002'), '  VIEC   t-001 ')")),
          page.evaluate("uniqueTitleErr(taskOfCode('T-002'), '  VIEC   t-001 ')"))
    check("G16 ten khac thi khong bao loi",
          page.evaluate("uniqueTitleErr(taskOfCode('T-002'), 'Mot cai ten chua ai dung')") == "")
    check("G17 chinh no giu nguyen ten cua no thi khong bao trung",
          page.evaluate("uniqueTitleErr(taskOfCode('T-002'), taskOfCode('T-002').title)") == "")
    check("G18 viec da xoa mem khong chiem cho ten",
          page.evaluate("uniqueTitleErr(taskOfCode('T-002'), taskOfCode('T-006').title)") == "",
          page.evaluate("uniqueTitleErr(taskOfCode('T-002'), taskOfCode('T-006').title)"))
    #  normTitle phai khop dung cach patch-04 chuan hoa trong SQL, neu khong giao
    #  dien cho luu ma database tu choi (hoac nguoc lai).
    check("G19 normTitle chuan hoa dung kieu SQL se lam",
          page.evaluate("normTitle('  Viec   A  ')") == "viec a",
          page.evaluate("normTitle('  Viec   A  ')"))
    page.evaluate("closeModal(true)")

    #  O phu thuoc co HAI phan: dropdown de them va cac nut × de bo. Khoa moi
    #  dropdown la van bo duoc phu thuoc -- khoa nua voi con te hon khong khoa,
    #  vi nhin thi tuong da chan.
    page.evaluate("openModal(taskOfCode('T-002').id, true)")      # true = chi xem
    check("G20 chi xem: dropdown bi khoa",
          page.evaluate("document.querySelector('#mDepAdd').disabled") is True)
    check("G20b chi xem: ca nut × cung bi khoa",
          page.evaluate("""() => [...document.querySelectorAll('#mDepChips button')]
                .every(b => b.disabled)"""))
    #  Va khoa phai GIU khi ve lai, khong chi dung o lan ve dau tien.
    page.evaluate("renderDepPicker(taskOfCode('T-002'))")
    check("G20c ve lai van con khoa, khong tu mo ra",
          page.evaluate("document.querySelector('#mDepAdd').disabled") is True and
          page.evaluate("""() => [...document.querySelectorAll('#mDepChips button')]
                .every(b => b.disabled)"""))
    page.evaluate("closeModal(true)")

    #  Nhan vien la PIC: sua duoc tien do nhung KHONG sua duoc phu thuoc.
    page.evaluate("enterApp(people.find(p => p.perm === 'nhan_vien'))")
    page.evaluate("setView('table'); openModal(taskOfCode('T-002').id)")
    check("G21 nhan vien khong sua duoc phu thuoc",
          page.evaluate("document.querySelector('#mDepAdd').disabled") is True and
          page.evaluate("""() => [...document.querySelectorAll('#mDepChips button')]
                .every(b => b.disabled)"""),
          page.evaluate("document.querySelector('#mDepAdd').disabled"))
    check("G21b nhung van sua duoc tien do",
          page.evaluate("document.querySelector('#mProg').disabled") is False)
    page.evaluate("closeModal(true)")

    # ============ H. TONG QUAN: loc theo PIC ============
    print("\nH. Tong quan — loc theo tung PIC ben canh ca phong")
    page.evaluate("enterApp(people.find(p => p.perm === 'truong_khoi')); setView('dash')")
    check("H1 co o loc PIC, mac dinh la ca phong",
          page.evaluate("document.querySelector('#dPic').value") == "" and
          page.evaluate("""() => document.querySelector('#dPic').options[0].textContent"""
                        ).strip().startswith("Cả phòng"),
          page.evaluate("""() => document.querySelector('#dPic').options[0].textContent"""))
    ca_phong = page.evaluate("document.querySelector('#stats').textContent")
    tong_phong = page.evaluate("snapshot(TODAY).total")
    check("H2 mac dinh dem ca phong", tong_phong == 5, tong_phong)

    nv = page.evaluate("people.find(p => p.perm === 'nhan_vien').id")
    page.evaluate("""(id) => { const s = document.querySelector('#dPic');
        s.value = id; s.dispatchEvent(new Event('change', { bubbles: true })); }""", nv)
    check("H3 loc theo 1 PIC thi chi dem viec cua nguoi do",
          page.evaluate("snapshot(TODAY).total") == 3, page.evaluate("snapshot(TODAY).total"))
    check("H4 man hinh noi ro so lieu dang tinh cho ai",
          "Tran Thi Nhan Vien" in page.inner_text("#dPicNote"), page.inner_text("#dPicNote"))
    check("H5 bang so lieu thuc su doi, khong chi doi chu",
          page.evaluate("document.querySelector('#stats').textContent") != ca_phong)
    #  Day moi la phep thu quan trong nhat cua khoi nay: loc o Tong quan KHONG
    #  duoc an sang man khac. computeMetrics() con nuoi duong gang o Gantt, ton
    #  gio o Bang viec va tien do o man Ke hoach.
    check("H6 loc o Tong quan KHONG lan sang cac man khac",
          page.evaluate("computeMetrics().live.length") == 5,
          page.evaluate("computeMetrics().live.length"))

    page.evaluate("""() => { const s = document.querySelector('#dPic');
        s.value = '_none'; s.dispatchEvent(new Event('change', { bubbles: true })); }""")
    check("H7 '_none' dem dung so viec chua gan ai",
          page.evaluate("snapshot(TODAY).total") == 0, page.evaluate("snapshot(TODAY).total"))
    page.evaluate("""() => { const t = taskOfCode('T-005'); t.pic = null; renderDash(computeMetrics()); }""")
    check("H7b gan 1 viec thanh chua co PIC -> '_none' dem duoc 1",
          page.evaluate("snapshot(TODAY).total") == 1, page.evaluate("snapshot(TODAY).total"))

    #  Nguoi dang duoc loc bien mat (bi xoa, doi phong, dang nhap tai khoan khac):
    #  phai tu tra ve ca phong, khong duoc hien 0 viec ma khong noi vi sao.
    page.evaluate("""(id) => { const s = document.querySelector('#dPic');
        s.value = id; s.dispatchEvent(new Event('change', { bubbles: true }));
        people = people.filter(p => p.id !== id);
        renderDash(computeMetrics()); }""", nv)
    check("H8 PIC dang loc bien mat -> tu tra ve ca phong",
          page.evaluate("dashPic") == "" and page.evaluate("document.querySelector('#dPic').value") == "",
          page.evaluate("dashPic"))
    check("H8b va dong chu giai thich cung bien mat theo",
          page.inner_text("#dPicNote").strip() == "", page.inner_text("#dPicNote"))

    real = [e for e in errs if "favicon" not in e]
    check("G/H khong sinh loi Console nao", not real, real)

    # ============ I. NHAC VIEC (chuong) ============
    print("\nI. Nhac viec — luat, pham vi, va chuong tren giao dien")
    #  Nap lai du lieu sach: khoi H co y XOA mot nguoi khoi `people` de thu tinh
    #  huong PIC bien mat, nen trang thai di vao day da ban.
    page.evaluate(SEED_JS, {"blocks": BLOCKS, "depts": DEPT, "people": PEOPLE,
                            "objs": OBJS, "tasks": TASKS})
    #  Du lieu gia san co gan nhu khong phat nhac nao, nen phai dung rieng. Dung
    #  D(n) -- ngay TUONG DOI so voi hom nay -- chu khong go ngay cung: go cung thi
    #  sang thang bo thu nay tu muc ma khong ai biet.
    page.evaluate("""() => {
      const SEP = people.find(p => p.perm === 'truong_khoi').id;
      const NV  = people.find(p => p.perm === 'nhan_vien').id;
      const mk = (code, o) => {
        const t = Object.assign({}, blankTask(), {
          id: 'al-' + code, code, title: 'Nhac ' + code, _new: false,
          pic: NV, obj: objectives[0].id, est: 8, act: null,
          start: D(-20), due: D(30), progress: 0, status: 'todo', createdAt: D(-20)
        }, o);
        tasks.push(t); return t;
      };
      mk('AL-1',  { due: D(-4) });                                              // qua han, chua ly do
      mk('AL-2',  { due: D(-10), delayTag: 'cho_phe_duyet' });                  // qua han lau, DA co ly do
      mk('AL-3',  { status: 'blocked', blockedSince: D(-1) });                  // bi chan, thieu ly do
      mk('AL-4',  { status: 'blocked', blockedReason: 'cho doi tac', blockedSince: D(-8) });
      mk('AL-5',  { due: D(0), progress: 80 });                                 // han hom nay, tien do kha
      mk('AL-6',  { due: D(2), progress: 70 });                                 // sap den han, tien do kha
      mk('AL-7',  { due: D(2), progress: 10 });                                 // sap den han, tien do THAP
      mk('AL-8',  { status: 'in_progress', progress: 0, started: D(-5) });      // dang lam ma 0%
      mk('AL-9',  { status: 'review', progress: 100 });                         // 100% ma chua Xong
      mk('AL-10', { status: 'done', progress: 100, done: D(-2), started: D(-9), act: null });
      mk('AL-11', { pic: SEP, est: null });                                     // thieu uoc luong — viec cua SEP
      mk('AL-12', { est: null });                                               // thieu uoc luong — viec cua NV
      mk('AL-13', { pic: null });                                               // chua gan ai
      renderAll();
    }""")

    LUAT = ("() => { const A = computeAlerts(computeMetrics());"
            " const r = {}; A.items.forEach(x => { (r[x.task.code] = r[x.task.code] || []).push(x.ma); });"
            " Object.keys(r).forEach(k => r[k].sort()); return r; }")

    page.evaluate("enterApp(people.find(p => p.perm === 'nhan_vien'))")
    nv = page.evaluate(LUAT)
    check("I1 qua han chua ly do", nv.get("AL-1") == ["qua_han_chua_ly_do"], nv.get("AL-1"))
    #  Da ghi ly do roi thi KHONG lap lai cau "chua ghi ly do" -- hai dong gan giong
    #  nhau tren cung mot viec chi lam so tren chuong phong len.
    check("I2 qua han lau: chi bao 1 dong, khong lap", nv.get("AL-2") == ["qua_han_lau"], nv.get("AL-2"))
    check("I3 bi chan thieu ly do", nv.get("AL-3") == ["chan_chua_ly_do"], nv.get("AL-3"))
    check("I4 bi chan lau (da co ly do)", nv.get("AL-4") == ["chan_lau"], nv.get("AL-4"))
    check("I5 han hom nay", nv.get("AL-5") == ["han_hom_nay"], nv.get("AL-5"))
    check("I6 sap den han", nv.get("AL-6") == ["sap_den_han"], nv.get("AL-6"))
    #  Tien do thap thi cau "tien do moi x%" thay han cho cau nhac suong: dung MOT dong.
    check("I7 sap den han + tien do thap: chi 1 dong, khong kem sap_den_han",
          nv.get("AL-7") == ["sap_han_tien_do_thap"], nv.get("AL-7"))
    check("I8 dang lam ma tien do 0%", nv.get("AL-8") == ["dang_lam_0"], nv.get("AL-8"))
    check("I9 100% ma chua chuyen Xong", nv.get("AL-9") == ["xong_100_chua_done"], nv.get("AL-9"))
    check("I10 xong ma chua dien gio thuc te", nv.get("AL-10") == ["done_chua_gio"], nv.get("AL-10"))

    #  ---- Pham vi: phan quan trong nhat cua khoi nay ----
    check("I11 nhan vien KHONG thay viec cua nguoi khac", "AL-11" not in nv, nv.get("AL-11"))
    #  Ca 4 o hygieneMiss doi deu nam ngoai EMP_FIELDS, nen nhom thieu-thong-tin
    #  khong phat gi cho nhan vien. Day la ket qua DUNG cua "an o ho khong sua duoc".
    check("I12 nhan vien KHONG bi bao o ma ho khong co quyen sua", "AL-12" not in nv, nv.get("AL-12"))
    check("I13 nhan vien KHONG nhan viec chua gan ai", "AL-13" not in nv, nv.get("AL-13"))

    page.evaluate("enterApp(people.find(p => p.perm === 'truong_khoi'))")
    sep = page.evaluate(LUAT)
    check("I14 sep thay o thieu tren viec CUA SEP", sep.get("AL-11") == ["thieu_thong_tin"], sep.get("AL-11"))
    check("I15 viec chua gan ai thi sep nhan", sep.get("AL-13") == ["thieu_pic"], sep.get("AL-13"))
    #  Sep cung CHI thay viec minh la PIC -- khong phan biet chuc vu. Muon don doc
    #  ca phong thi dung Bang viec.
    check("I16 sep KHONG thay viec cua nhan vien", "AL-1" not in sep and "AL-7" not in sep,
          [k for k in sep if k.startswith("AL-")])

    #  ---- Giao dien ----
    page.evaluate("enterApp(people.find(p => p.perm === 'nhan_vien'))")
    n_nv = page.evaluate("computeAlerts(computeMetrics()).n")
    check("I17 so tren chuong khop so nhac viec that",
          page.inner_text("#bellCnt").strip() == str(n_nv) and n_nv > 0,
          (page.inner_text("#bellCnt"), n_nv))
    page.evaluate("document.querySelector('#btnBell').click()")
    check("I18 bam chuong thi panel mo ra",
          page.evaluate("!document.querySelector('#bellPanel').hidden"))
    check("I19 panel hien TEN viec va cau can lam gi",
          "Nhac AL-1" in page.inner_text("#bellPanel"), page.inner_text("#bellPanel")[:160])

    page.evaluate("""() => document.querySelector('#bellPanel [data-alert="al-AL-1"]').click()""")
    check("I20 bam mot dong thi card gon hien ra",
          page.evaluate("!document.querySelector('#sideCard').hidden"))
    check("I21 card gon dung viec vua bam",
          "Nhac AL-1" in page.inner_text("#sideCard"), page.inner_text("#sideCard")[:120])
    check("I22 panel tu dong sau khi chon",
          page.evaluate("document.querySelector('#bellPanel').hidden") is True)
    #  "Song song" nghia la tab dang xem VAN DOC DUOC, khong bi che.
    check("I23 card mo SONG SONG, khong che tab dang xem",
          page.evaluate("""() => { const c = document.querySelector('#content');
                const r = c.getBoundingClientRect(); return r.width > 300 && r.height > 200; }"""),
          page.evaluate("""() => JSON.stringify(document.querySelector('#content').getBoundingClientRect())"""))
    check("I24 card chi XEM — khong co o nhap nao trong card",
          page.evaluate("""() => document.querySelectorAll('#sideCard input, #sideCard select, #sideCard textarea').length""") == 0)
    page.evaluate("document.querySelector('#sideOpen').click()")
    check("I25 nut 'Mo viec' bat ra hop sua day du",
          page.evaluate("document.querySelector('#modal').classList.contains('on')"))
    page.evaluate("closeModal(true)")
    page.evaluate("closeSide()")
    check("I26 dong card thi no bien mat han",
          page.evaluate("document.querySelector('#sideCard').hidden") is True)

    #  Sua xong thi nhac tu bien mat — khong can co che "danh dau da doc" nao.
    page.evaluate("""() => { taskOfCode('AL-1').delayTag = 'cho_phe_duyet'; renderAll(); }""")
    check("I27 dien ly do xong thi nhac tu bien mat",
          page.evaluate("""() => computeAlerts(computeMetrics()).items
                .filter(x => x.task.code === 'AL-1' && x.ma === 'qua_han_chua_ly_do').length""") == 0)
    check("I28 va so tren chuong giam dung 1",
          page.evaluate("computeAlerts(computeMetrics()).n") == n_nv - 1)

    #  Khong con nhac nao thi AN han so, dung hien so 0.
    #
    #  XOA SACH tasks chu khong chi loc bo AL-*. Ban dau chi loc AL-*, va phep
    #  thu nay DA MUC THEO LICH: bo du lieu goc dung ngay CUNG (T-001 han
    #  25/12/2026, tien do 40%), nen tu 22/12/2026 tro di no tu phat
    #  sap_han_tien_do_thap va con so khong bao gio ve 0. Dieu can kiem o day la
    #  "khong con nhac nao thi an con so", nen cach dung la dung mot trang thai
    #  that su rong, khong phu thuoc hom nay la ngay may.
    page.evaluate("""() => { tasks = []; renderAll(); }""")
    check("I29 het nhac viec thi an han con so, khong hien 0",
          page.evaluate("computeAlerts(computeMetrics()).n") == 0 and
          page.evaluate("document.querySelector('#bellCnt').hidden") is True)

    real = [e for e in errs if "favicon" not in e]
    check("I30 khong sinh loi Console nao", not real, real)
    page.close()

    # ============ J. CONG VIEC DINH KY ============
    #  Khoi I da XOA SACH tasks o phep thu I29, nen phai nap lai truoc khi dung.
    print("\nJ. Cong viec dinh ky — cong ky, nhan ky, goi y tao ky sau")
    page, errs, missing = new_page(browser)
    page.goto(BASE + "/index.html", wait_until="networkidle")
    page.wait_for_function("typeof sb !== 'undefined' && sb !== null", timeout=25000)
    page.evaluate(SEED_JS, {"blocks": BLOCKS, "depts": DEPT, "people": PEOPLE,
                            "objs": OBJS, "tasks": TASKS})
    page.evaluate("enterApp(people.find(p => p.perm === 'truong_khoi'))")

    # ---- J1-J8: cong ky. Ngay CUNG o day la co y: day la so hoc lich thuan tuy,
    #      khong lien quan hom nay la ngay may, nen no khong muc theo thoi gian.
    ck = lambda d, r: page.evaluate(f"congKy('{d}', '{r}')")
    check("J1 tuan = +7 ngay", ck("2027-01-04", "tuan") == "2027-01-11", ck("2027-01-04", "tuan"))
    check("J2 hai tuan = +14 ngay", ck("2027-01-04", "hai_tuan") == "2027-01-18", ck("2027-01-04", "hai_tuan"))
    check("J3 thang = +1 thang", ck("2027-01-15", "thang") == "2027-02-15", ck("2027-01-15", "thang"))
    check("J4 quy = +3 thang", ck("2027-01-15", "quy") == "2027-04-15", ck("2027-01-15", "quy"))
    check("J5 nam = +1 nam", ck("2027-01-15", "nam") == "2028-01-15", ck("2027-01-15", "nam"))
    #  Ba phep duoi day la ly do ham congThang() ton tai. new Date(y, m+1, 31)
    #  cua JavaScript TU TRAN sang thang sau: 31/01 + 1 thang se thanh 03/03.
    #  De no tran thi viec "cuoi thang" se bo dan sang dau thang sau qua tung ky.
    check("J6 31/01 + 1 thang = 28/02, KHONG phai 03/03",
          ck("2027-01-31", "thang") == "2027-02-28", ck("2027-01-31", "thang"))
    check("J7 29/02 nam nhuan + 1 nam = 28/02",
          ck("2028-02-29", "nam") == "2029-02-28", ck("2028-02-29", "nam"))
    check("J8 30/11 + 1 quy = 28/02 (thang dich chi co 28 ngay)",
          ck("2026-11-30", "quy") == "2027-02-28", ck("2026-11-30", "quy"))
    check("J8b chu ky la = tra null, khong doan bua",
          page.evaluate("congKy('2027-01-04', 'moi_ngay')") is None)

    # ---- J9-J12: nhan ky gan vao ten
    nk = lambda d, r: page.evaluate(f"nhanKy('{d}', '{r}')")
    #  04/01/2027 la thu Hai cua tuan ISO 01.
    check("J9 tuan -> ' — Tuan WW/YYYY'", nk("2027-01-04", "tuan") == " — Tuần 01/2027", nk("2027-01-04", "tuan"))
    check("J10 thang -> ' — TMM/YYYY'", nk("2027-03-09", "thang") == " — T03/2027", nk("2027-03-09", "thang"))
    check("J11 quy -> ' — Qn/YYYY'", nk("2027-08-09", "quy") == " — Q3/2027", nk("2027-08-09", "quy"))
    check("J12 nam -> ' — YYYY'", nk("2027-08-09", "nam") == " — 2027", nk("2027-08-09", "nam"))
    #  Nam cua TUAN khong phai luc nao cung la nam tren lich.
    check("J12b 31/12/2029 nam trong tuan 01 cua 2030 (ISO-8601)",
          nk("2029-12-31", "tuan") == " — Tuần 01/2030", nk("2029-12-31", "tuan"))

    # ---- J13-J14: cat hau to cu
    tg = lambda x: page.evaluate("(x) => tenGoc(x)", x)
    check("J13 cat dung hau to ky", tg("Kiem tra sau benh — Tuần 03/2027") == "Kiem tra sau benh",
          tg("Kiem tra sau benh — Tuần 03/2027"))
    check("J13b cat ca 4 dang",
          [tg("A — T01/2027"), tg("A — Q1/2027"), tg("A — 2027")] == ["A", "A", "A"])
    #  KHONG duoc cat nham ten that su ket thuc bang so.
    check("J14 khong cat nham ten binh thuong",
          [tg("Bao cao lo B3"), tg("Ke hoach 2027"), tg("Du an 2027 — giai doan 1")]
          == ["Bao cao lo B3", "Ke hoach 2027", "Du an 2027 — giai doan 1"],
          [tg("Bao cao lo B3"), tg("Ke hoach 2027"), tg("Du an 2027 — giai doan 1")])
    check("J14b khong doi tu kep khi noi lai ten ky sau",
          page.evaluate("() => tenKySau({title:'X — Tuần 03/2027', recur:'tuan'}, '2027-01-25')")
          == "X — Tuần 04/2027",
          page.evaluate("() => tenKySau({title:'X — Tuần 03/2027', recur:'tuan'}, '2027-01-25')"))

    # ---- J15-J22: goi y
    #  Dung D(n) — ngay TUONG DOI qua chinh ham cua app — chu khong ngay cung,
    #  de bo thu khong muc theo thoi gian nhu phep thu I29 da tung.
    NAP_KY = """(d) => {
      const me = people.find(p => p.perm === 'truong_khoi').id;
      const ai = people.find(p => p.perm === 'nhan_vien').id;
      const mk = (code, recur, duePlus, pic, group) => ({
        schema_version:1, deleted:false, id:'id-'+code, code:code, dept:'d1',
        title:'Viec '+code, desc:'', pic:pic, coord:'', obj:null, type:'van_hanh',
        imp:false, urg:false, status:'todo', start:D(duePlus-3), due:D(duePlus),
        baseDue:D(duePlus), started:null, done:null, progress:60, est:4, act:null,
        dep:[], blockedReason:null, blockedSince:null, delayTag:null,
        reopen:0, dueChanges:0, recur:recur, recurGroup:group,
        createdAt:D(-1), order:0
      });
      tasks = [
        mk('RC-TUAN',  'tuan',     -1, me, 'g-tuan'),    // ky sau +6  -> con 6 ngay, nguong 2  -> CHUA
        mk('RC-GAN',   'tuan',     -5, me, 'g-gan'),     // ky sau +2  -> con 2 ngay, nguong 2  -> CO
        mk('RC-THANG', 'thang',   -27, me, 'g-thang'),   // ky sau ~+3 -> nguong 5             -> CO
        mk('RC-NAM',   'nam',     -10, me, 'g-nam'),     // ky sau ~+355                        -> CHUA
        mk('RC-NGUOI', 'tuan',     -5, ai, 'g-nguoi'),   // cua NGUOI KHAC                      -> CHUA
        mk('RC-CU',    'tuan',    -40, me, 'g-chuoi'),   // ky cu trong cung mot chuoi
        mk('RC-MOI',   'tuan',     -5, me, 'g-chuoi')    // ky moi nhat cua chuoi do            -> CO (1 lan)
      ];
      renderAll();
      return tasks.length;
    }"""
    page.evaluate(NAP_KY, {})
    ma_goi_y = lambda: page.evaluate("() => goiYDinhKy().map(g => g.task.code).sort()")
    check("J15 chua toi nguong thi IM (tuan, con 6 ngay)", "RC-TUAN" not in ma_goi_y(), ma_goi_y())
    check("J16 toi nguong thi goi y (tuan, con 2 ngay)", "RC-GAN" in ma_goi_y(), ma_goi_y())
    check("J17 nguong theo tung chu ky — thang bao truoc 5 ngay",
          "RC-THANG" in ma_goi_y(), ma_goi_y())
    check("J18 viec hang nam con xa thi IM", "RC-NAM" not in ma_goi_y(), ma_goi_y())
    check("J19 KHONG thay chuoi cua nguoi khac", "RC-NGUOI" not in ma_goi_y(), ma_goi_y())
    check("J20 mot chuoi chi goi y MOT lan, tu ky moi nhat",
          ma_goi_y().count("RC-MOI") == 1 and "RC-CU" not in ma_goi_y(), ma_goi_y())
    #  Dung chuoi = xoa chu ky tren ky MOI NHAT. Neu goiYDinhKy() loc theo recur
    #  ngay luc gom nhom thi ky cu se len lam moc va chuoi khong bao gio dung.
    page.evaluate("() => { taskOfCode('RC-MOI').recur = null; renderAll(); }")
    check("J21 xoa chu ky o ky moi nhat thi CA CHUOI dung",
          "RC-MOI" not in ma_goi_y() and "RC-CU" not in ma_goi_y(), ma_goi_y())
    page.evaluate("() => { taskOfCode('RC-MOI').recur = 'tuan'; renderAll(); }")

    # ---- J22-J23: goi y vao chuong, dung nhom va dung thu tu
    check("J22 goi y nam trong nhom dinh_ky cua chuong",
          page.evaluate("""() => computeAlerts(computeMetrics()).theoNhom.dinh_ky
                .map(x => x.task.code).sort()""") == sorted(ma_goi_y()),
          page.evaluate("() => computeAlerts(computeMetrics()).theoNhom.dinh_ky.map(x => x.task.code)"))
    #  Goi y la loi moi, khong phai van de: no phai xep SAU moi nhac viec khac.
    check("J23 goi y xep CUOI, khong chen len tren viec qua han",
          page.evaluate("""() => { const it = computeAlerts(computeMetrics()).items;
                const i = it.findIndex(x => x.sev === 'dinh_ky');
                return i < 0 || it.slice(i).every(x => x.sev === 'dinh_ky'); }"""))

    # ---- J24-J28: giao dien
    page.evaluate("setView('table')")
    page.evaluate("openModal(taskOfCode('RC-GAN').id, false)")
    check("J24 o Chu ky co trong bieu mau", page.locator("#mRecur").count() == 1)
    check("J24b o Chu ky hien dung gia tri dang luu",
          page.evaluate("document.querySelector('#mRecur').value") == "tuan")
    check("J25 nut 'Tao viec ky sau' hien khi viec co chu ky",
          page.locator("#mKySau").count() == 1)
    truoc = page.evaluate("tasks.length")
    page.evaluate("document.querySelector('#mKySau').click()")
    check("J26 bam vao thi mo BIEU MAU TAO VIEC, chua ghi gi xuong DB",
          page.evaluate("document.querySelector('#mHeadTitle').textContent").strip() == "Tạo việc mới",
          page.evaluate("document.querySelector('#mHeadTitle').textContent"))
    check("J26b ten da gan nhan ky moi, khong chong hai nhan",
          page.evaluate("document.querySelector('#mTitle').value").count("—") == 1,
          page.evaluate("document.querySelector('#mTitle').value"))
    check("J26c han da tinh san = ky sau cua viec goc",
          page.evaluate("document.querySelector('#mDue').value")
          == page.evaluate("() => congKy(taskOfCode('RC-GAN').due, 'tuan')"),
          page.evaluate("document.querySelector('#mDue').value"))
    check("J26d chu ky duoc chep sang ky moi",
          page.evaluate("document.querySelector('#mRecur').value") == "tuan")
    page.evaluate("closeModal(true)")
    check("J27 huy thi khong de lai dong rac nao",
          page.evaluate("tasks.length") == truoc, page.evaluate("tasks.length"))

    #  Nhan vien khong duoc dat chu ky — dung lai lockFields(), khong viet luat rieng.
    page.evaluate("enterApp(people.find(p => p.perm === 'nhan_vien')); renderAll()")
    page.evaluate("setView('table')")
    page.evaluate("() => { const t = tasks.find(x => x.pic === ME && !x.deleted); openModal(t.id, false); }")
    check("J28 nhan vien: o Chu ky bi khoa",
          page.evaluate("document.querySelector('#mRecur').disabled") is True)
    page.evaluate("closeModal(true)")

    #  J30: moi cot ma mapTask() DOC phai nam trong TASK_COLS.
    #
    #  Phep thu nay ra doi vi mot lan THU PHA that bai. Bo "recur, recur_group"
    #  khoi TASK_COLS ma ca 160 phep thu van xanh — vi bo thu nap du lieu gia
    #  thang qua mapTask(), khong bao gio chay cau truy van that. Tren may that
    #  thi PostgREST khong tra ve cot do, mapTask doc ra undefined, va chuc nang
    #  dinh ky chet lang: khong loi, khong canh bao, chi la khong bao gio goi y.
    #
    #  Doi chieu tinh giua hai thu phai khop nhau la cach duy nhat bat duoc no
    #  ma khong can mot Supabase that.
    #  r""" — chuoi RAW. Khong co chu r thi Python doc \b thanh ky tu backspace,
    #  regex khong khop gi, `thieu` luon rong va phep thu luon PASS du app hong.
    #  Dung la no DA nhu vay mot lan, va chi lo ra luc thu pha.
    thieu = page.evaluate(r"""() => {
        const doc = [...mapTask.toString().matchAll(/\bt\.([a-z_]+)/g)].map(m => m[1]);
        const xin = TASK_COLS.split(',').map(x => x.trim());
        return [...new Set(doc)].filter(c => !xin.includes(c));
    }""")
    check("J30 moi cot mapTask() doc deu co trong TASK_COLS", thieu == [], thieu)

    #  J31: moi cot kieu uuid phai nhan dung dang uuid.
    #
    #  Phep thu nay ra doi tu mot LOI THAT tren may chay that:
    #      invalid input syntax for type uuid: "nhap-1797992894625-942"
    #  Toi dung newId() de cap ma chuoi cho recur_group. newId() co y sinh ma
    #  TAM dang "nhap-<thoi diem>-<so>" cho dong chua ton tai duoi database —
    #  no khong bao gio duoc gui di, vi Postgres tu cap id luc insert. Con
    #  recur_group thi CO duoc gui di, va Postgres tu choi thang.
    #
    #  Ca 161 phep thu truoc do deu xanh, vi khong phep nao cham toi database.
    #  Doi chieu tinh ngay tai taskToRow() la cach bat duoc no ma khong can mot
    #  Supabase that.
    xau = page.evaluate(r"""() => {
        const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        const COT_UUID = ['pic_id', 'objective_id', 'recur_group'];
        const t = Object.assign(blankTask(), { recur: 'tuan', recurGroup: null, pic: null, obj: null });
        const row = taskToRow(t);
        const hong = COT_UUID.filter(c => row[c] !== null && !UUID.test(String(row[c])));
        //  recur_group BAT BUOC phai duoc cap ma khi co chu ky — null o day nghia
        //  la chuoi khong bao gio gom duoc, va chu ky khai xong se khong goi y gi.
        if (row.recur_group === null) hong.push('recur_group/khong-duoc-cap-ma');
        return hong.map(c => c + '=' + row[c]);
    }""")
    check("J31 cot kieu uuid chi nhan dung dang uuid", xau == [], xau)
    check("J31b newGroupId() sinh uuid v4 hop le, khac nhau moi lan",
          page.evaluate(r"""() => {
              const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
              const a = Array.from({length: 50}, () => newGroupId());
              return a.every(x => UUID.test(x)) && new Set(a).size === 50;
          }"""))

    real = [e for e in errs if "favicon" not in e]
    check("J32 khong sinh loi Console nao", not real, real)
    page.close()

    # ============ K. GANTT — THANH NGAY THANG DINH KHI CUON ============
    print("\nK. Gantt — thanh ngay thang phai dinh lai khi cuon doc")
    page, errs, missing = new_page(browser)
    page.goto(BASE + "/index.html", wait_until="networkidle")
    page.wait_for_function("typeof sb !== 'undefined' && sb !== null", timeout=25000)
    page.evaluate(SEED_JS, {"blocks": BLOCKS, "depts": DEPT, "people": PEOPLE,
                            "objs": OBJS, "tasks": TASKS})
    page.evaluate("enterApp(people.find(p => p.perm === 'truong_khoi'))")

    #  6 viec x 44px = 264px, chua cham max-height:66vh nen #gwrap KHONG CO thanh
    #  cuon. Do "dinh khi cuon" tren mot khung khong cuon duoc thi phep thu nao
    #  cung xanh ma khong chung minh gi het. Nen phai nhan ban cho du dai, va keo
    #  han mot ban ra +120 ngay de co ca thanh cuon NGANG — cot ten viec dinh theo
    #  chieu ngang cung phai duoc kiem trong cung mot lan.
    page.evaluate("""() => {
        const goc = tasks.filter(t => t.start && t.due && !t.deleted), them = [];
        for (let i = 0; i < 40; i++) {
            const c = JSON.parse(JSON.stringify(goc[i % goc.length]));
            c.id = 'gx' + i; c.code = 'GX-' + String(i).padStart(3, '0');
            c.title = 'Viec nhan ban ' + i; c.dep = []; c.order = 1000 + i;
            if (i === 0) c.due = addD(c.start, 120);
            them.push(c);
        }
        tasks = tasks.concat(them);
    }""")
    page.evaluate("setView('gantt'); $('#gZoom').value = 'day'; renderGantt();")
    page.wait_for_timeout(180)

    do_g = lambda: page.evaluate("""() => {
        const w  = document.querySelector('#gwrap'), wr = w.getBoundingClientRect();
        const hs = [...w.querySelectorAll('.ghead')];
        const cot = w.querySelector('.ghead.gcell-l').parentElement;
        return { cuonDoc:  w.scrollHeight > w.clientHeight + 4,
                 cuonNgang: w.scrollWidth > w.clientWidth  + 4,
                 n: hs.length,
                 dinhTren: hs.map(h => Math.round(h.getBoundingClientRect().top - wr.top)),
                 dinhTrai: Math.round(cot.getBoundingClientRect().left - wr.left) };
    }""")

    g0 = do_g()
    check("K1 #gwrap that su cuon duoc CA HAI chieu", g0["cuonDoc"] and g0["cuonNgang"], g0)
    check("K2 co dung hai thanh tieu de: cot ten viec + thanh ngay", g0["n"] == 2, g0["n"])

    #  Day dung la con bug da gap: renderGantt() dat style="...;position:relative"
    #  NOI TUYEN len thanh ngay. Style noi tuyen thang selector class, nen
    #  position:sticky cua .ghead khong bao gio co hieu luc — ma doc file CSS thi
    #  van thay sticky nam do, tuong la xong. Chi computed style moi bat duoc.
    pos = page.evaluate("""() => [...document.querySelectorAll('#gwrap .ghead')]
                               .map(el => getComputedStyle(el).position)""")
    check("K3 ca hai thanh tieu de deu sticky that su", pos == ["sticky", "sticky"], pos)
    #  r""" BAT BUOC: chuoi JS nay co \s. Trong chuoi Python thuong, \s khong phai
    #  escape hop le — Python 3.12 canh bao, va cai bay nay tung bien phep thu J30
    #  thanh phep thu RONG (\b bi doc thanh ky tu backspace, regex khong khop gi,
    #  lan nao cung xanh). Thay doi dong nay thi phai giu nguyen chu r.
    de_len = page.evaluate(r"""() => [...document.querySelectorAll('#gwrap .ghead')]
        .map(el => el.getAttribute('style') || '')
        .filter(st => /(^|;)\s*position\s*:/i.test(st))""")
    check("K4 khong thanh nao bi dat position noi tuyen de len class", de_len == [], de_len)

    page.evaluate("document.querySelector('#gwrap').scrollTop = 400")
    page.wait_for_timeout(120)
    g1 = do_g()
    check("K5 cuon doc 400px: CA HAI thanh tieu de van dinh tren dau khung",
          all(abs(v) <= 2 for v in g1["dinhTren"]), g1["dinhTren"])

    page.evaluate("document.querySelector('#gwrap').scrollLeft = 500")
    page.wait_for_timeout(120)
    g2 = do_g()
    check("K6 cuon ngang 500px: cot ten viec van dinh ben trai",
          abs(g2["dinhTrai"]) <= 2, g2["dinhTrai"])
    check("K7 cuon ca hai chieu: thanh ngay VAN dinh tren dau",
          all(abs(v) <= 2 for v in g2["dinhTren"]), g2["dinhTren"])

    #  Dinh dung cho ma bi thanh viec ve de len thi cung bang khong. Do bang
    #  elementFromPoint ngay giua thanh ngay, luc dang cuon: phai cham trung thanh
    #  tieu de, khong phai .gbar. Day la phep thu cho z-index, khong phai position.
    cham = page.evaluate("""() => {
        const w = document.querySelector('#gwrap'), wr = w.getBoundingClientRect();
        const el = document.elementFromPoint(wr.left + wr.width * 0.7, wr.top + 15);
        if (!el) return 'khong-cham-gi';
        return el.closest('.ghead') ? 'ghead' : (el.className || el.tagName);
    }""")
    check("K8 thanh ngay nam TREN cac thanh viec, khong bi che", cham == "ghead", cham)

    #  Dinh bang position:fixed cung "dung yen" nhung be rong se tinh theo cua so
    #  chu khong theo vung thoi gian, va thanh ngay se lech khoi cac thanh viec.
    #  So be rong voi the cha la cach phan biet sticky that va fixed.
    rong = page.evaluate("""() => {
        const h = [...document.querySelectorAll('#gwrap .ghead')].pop();
        return { thanh: h.offsetWidth, cha: h.parentElement.offsetWidth };
    }""")
    check("K9 thanh ngay rong dung bang vung thoi gian (sticky, khong phai fixed)",
          rong["thanh"] == rong["cha"], rong)

    #  Dinh dung cho, rong dung be, nam dung lop — ma nen trong suot thi cac thanh
    #  viec van chay xuyen qua chu ngay thang. z-index khong cuu duoc dieu do, chi
    #  mau nen moi cuu. elementFromPoint o K8 KHONG bat duoc loi nay.
    nen = page.evaluate("""() => [...document.querySelectorAll('#gwrap .ghead')]
                               .map(el => getComputedStyle(el).backgroundColor)""")
    trong = [c for c in nen if c in ('transparent', 'rgba(0, 0, 0, 0)')]
    check("K9b ca hai thanh tieu de co nen duc, khong trong suot", trong == [], nen)

    real = [e for e in errs if "favicon" not in e]
    check("K10 khong sinh loi Console nao", not real, real)
    page.close()


if __name__ == "__main__":
    main()
