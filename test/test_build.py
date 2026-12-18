# -*- coding: utf-8 -*-
"""Kiem thu BAN DEPLOY, khong phai ban chay o may.

test_ui.py chay 54 phep thu tren index.html, nhung no TU VIET config.js cua rieng
no roi xoa di. Nghia la cai config.js that su duoc deploy -- cai do build.js sinh
ra tu bien moi truong -- khong he duoc trinh duyet nao doc thu. Day la khe ho
chi lo ra SAU khi deploy, dung kieu hong dat nhat.

File nay bit dung khe ho do:
  1. Chay `node build.js` voi bien moi truong gia (role = anon, URL khong co that
     -- khong he goi mang, createClient chi dung chuoi).
  2. Phuc vu thu muc public/ Y NGUYEN, khong dong vao config.js.
  3. Mo bang Chromium that, kiem window.TASKBOARD_CONFIG dung tung ky tu va
     client Supabase dung len duoc.
  4. Kiem public/ khong lot file khong duoc phep ra web.

Chay:  python test/test_build.py <thu_muc_TaskBoard>
       (dat NODE=<duong dan node.exe> neu node khong nam tren PATH)
"""
import functools
import hashlib
import http.server
import json
import os
import re
import socketserver
import subprocess
import sys
import threading

from playwright.sync_api import sync_playwright

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = os.path.abspath(sys.argv[1])
OUT = os.path.join(ROOT, "public")
PORT = 8793
BASE = f"http://127.0.0.1:{PORT}"
NODE = os.environ.get("NODE", "node")

#  Khoa gia: dung hinh dang JWT, payload co role="anon". Khong phai khoa that,
#  khong goi mang. Chi can dung hinh de build.js cho qua va de ta so sanh chuoi.
FAKE_URL = "https://vi-du-khong-co-that.supabase.co"
FAKE_KEY = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"
    ".eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZpLWR1Iiwicm9sZSI6ImFub24iLCJpYXQiOjEsImV4cCI6Mn0"
    ".chu-ky-gia-khong-dung-duoc"
)

#  Dung nhung thu nay duoc ra web, khong hon. Duong dan tuong doi, dung "/".
CHO_PHEP = {"index.html", "app.js", "config.js", "logo.png", "favicon.png",
            "vendor/supabase-js.js"}

passed, failed = [], []


def check(name, cond, detail=""):
    (passed if cond else failed).append(name)
    print(("  PASS  " if cond else "  FAIL  ") + name +
          (("   -> " + str(detail)) if detail and not cond else ""))


def doc_header_vercel():
    """Doc nguyen van cac header trong vercel.json.

    Quan trong: bo kiem thu KHONG tu viet lai CSP cua rieng no. Mot CSP cheo
    nhau voi file that thi phep thu "CSP khong lam vo app" khong chung minh
    duoc gi ve ban deploy. Doc thang tu vercel.json de cai duoc kiem chinh la
    cai se chay."""
    v = json.load(open(os.path.join(ROOT, "vercel.json"), encoding="utf-8"))
    chung, theo_duong = [], {}
    for nhom in v.get("headers", []):
        src = nhom["source"]
        cap = [(h["key"], h["value"]) for h in nhom["headers"]]
        if src == "/(.*)":
            chung += cap
        else:
            theo_duong.setdefault(src, []).extend(cap)
    return chung, theo_duong


HDR_CHUNG, HDR_DUONG = doc_header_vercel()


class Handler(http.server.SimpleHTTPRequestHandler):
    """Phuc vu public/ va gan dung nhung header ma Vercel se gan."""

    def end_headers(self):
        for k, v in HDR_CHUNG:
            self.send_header(k, v)
        for k, v in HDR_DUONG.get(self.path.split("?")[0], []):
            self.send_header(k, v)
        super().end_headers()

    def log_message(self, *a):
        pass


def serve():
    handler = functools.partial(Handler, directory=OUT)
    httpd = socketserver.TCPServer(("127.0.0.1", PORT), handler)
    httpd.allow_reuse_address = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()


FAKE_SERVICE = (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"
    ".eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZpLWR1Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MSwiZXhwIjoyfQ"
    ".chu-ky-gia-khong-dung-duoc"
)


def chay(bien):
    """Chay build.js voi dung bo bien moi truong nay. Tra ve (ma_thoat, dau_ra)."""
    env = {k: v for k, v in os.environ.items()
           if k not in ("SUPABASE_URL", "SUPABASE_ANON_KEY")}
    env.update(bien)
    r = subprocess.run([NODE, "build.js"], cwd=ROOT, env=env, capture_output=True,
                       text=True, encoding="utf-8", errors="replace")
    return r.returncode, (r.stdout or "") + (r.stderr or "")


def main():
    #  Build PHAI do khi cau hinh sai. Day moi la phan quan trong: mot build "thanh
    #  cong" voi cau hinh sai se deploy ra trang hong, va chi co nguoi dung mo len
    #  moi biet. Build do thi nhin thay ngay tren Vercel.
    print("0. build.js phai TU CHOI cau hinh sai")

    ma, out = chay({})
    check("B0a thieu ca hai bien -> ma thoat 1", ma == 1, out)
    check("B0b bao dung ten ca hai bien con thieu",
          "SUPABASE_URL" in out and "SUPABASE_ANON_KEY" in out, out)

    ma, out = chay({"SUPABASE_URL": FAKE_URL})
    check("B0c co URL nhung thieu key -> van ma thoat 1", ma == 1, out)

    ma, out = chay({"SUPABASE_ANON_KEY": FAKE_KEY})
    check("B0d co key nhung thieu URL -> van ma thoat 1", ma == 1, out)

    #  Nham lan tai hai nhat: dan service_role key vao bien nay. Key do bo qua sach
    #  RLS, ma build dua thang no vao trinh duyet cua moi nguoi.
    ma, out = chay({"SUPABASE_URL": FAKE_URL, "SUPABASE_ANON_KEY": FAKE_SERVICE})
    check("B0e key co role=service_role -> ma thoat 1", ma == 1, out)
    check("B0f bao ro ly do la service_role", "service_role" in out, out)

    print("\n1. Chay build.js")
    env = dict(os.environ, SUPABASE_URL=FAKE_URL, SUPABASE_ANON_KEY=FAKE_KEY)
    r = subprocess.run([NODE, "build.js"], cwd=ROOT, env=env,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    check("B1 build.js chay xong, ma thoat 0", r.returncode == 0,
          (r.stdout or "") + (r.stderr or ""))
    if r.returncode != 0:
        print("\nBuild hong thi khong kiem tiep duoc.")
        sys.exit(1)

    print("\n2. Kiem thu muc public/")
    co = set()
    for thu_muc, _, ten in os.walk(OUT):
        for t in ten:
            co.add(os.path.relpath(os.path.join(thu_muc, t), OUT).replace("\\", "/"))
    check("B2 public/ chi co dung file duoc phep", co == CHO_PHEP,
          "thua/thieu: " + str(co ^ CHO_PHEP))
    check("B3 index.html giong het ban goc tung byte",
          sha(os.path.join(OUT, "index.html")) == sha(os.path.join(ROOT, "index.html")))
    for f in ("app.js", "logo.png", "favicon.png", "vendor/supabase-js.js"):
        check(f"B3b {f} giong ban goc tung byte",
              sha(os.path.join(OUT, f)) == sha(os.path.join(ROOT, f)))
    for cam in ("db", "test", "supabase", ".git", "config.example.js", "README.md"):
        check(f"B4 public/ khong chua {cam}", not os.path.exists(os.path.join(OUT, cam)))

    #  Thu vien la file cua nguoi khac, 223 KB, khong ai doc het duoc. Thu duy
    #  nhat giu no trung thuc la con so sha256 ghi trong vendor/README.md, doi
    #  chieu duoc voi tarball npm. Neu file bi doi ma so khong doi -> test do.
    doc = open(os.path.join(ROOT, "vendor", "README.md"), encoding="utf-8").read()
    m = re.search(r"sha256 file này \| `([0-9a-f]{64})`", doc)
    check("B19 vendor/README.md co ghi sha256", m is not None)
    if m:
        check("B19b sha256 thu vien khop con so da ghi",
              sha(os.path.join(ROOT, "vendor", "supabase-js.js")) == m.group(1),
              "file=" + sha(os.path.join(ROOT, "vendor", "supabase-js.js")) + " ghi=" + m.group(1))

    print("\n3. Mo ban deploy bang Chromium that")
    serve()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page()
        errs, bad = [], []
        page.on("console", lambda m: errs.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        page.on("response", lambda r: bad.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        #  Moi yeu cau mang ra NGOAI 127.0.0.1 deu bi ghi lai. Day la phep thu
        #  truc tiep cho "khong con phu thuoc CDN nao".
        ngoai = []
        page.on("request", lambda r: ngoai.append(r.url) if not r.url.startswith(BASE) else None)
        resp = page.goto(BASE + "/index.html", wait_until="networkidle")

        cfg = page.evaluate("window.TASKBOARD_CONFIG || null")
        check("B5 trinh duyet doc duoc config.js do build.js sinh", cfg is not None)
        check("B6 url dung tung ky tu", cfg and cfg.get("url") == FAKE_URL, cfg)
        check("B7 anonKey dung tung ky tu", cfg and cfg.get("anonKey") == FAKE_KEY)

        try:
            page.wait_for_function("typeof sb !== 'undefined' && sb !== null", timeout=15000)
            ok_sb = True
        except Exception as e:
            ok_sb = False
        check("B8 client Supabase dung len duoc tu config nay", ok_sb)

        check("B9 o dang nhap mo khoa (khong bao 'Thieu cau hinh')",
              page.is_enabled("#btnLogin") and page.is_enabled("#luser"))
        #  Quen them file vao mang COPY cua build.js la kieu hong chi lo ra sau
        #  khi deploy: o may van chay ngon vi file nam ngay canh index.html.
        tai = page.evaluate("""() => {
            const r = {};
            document.querySelectorAll('img').forEach(i => {
              r[i.getAttribute('src')] = i.complete && i.naturalWidth > 0;
            });
            const ic = document.querySelector('link[rel=icon]');
            r['__favicon'] = ic ? ic.getAttribute('href') : null;
            return r;
        }""")
        check("B10a moi <img> deu tai duoc anh that", tai and all(
            v for k, v in tai.items() if k != "__favicon"), tai)
        check("B10b co khai bao favicon", tai.get("__favicon") == "favicon.png", tai)
        check("B10 khong co file nao 404", not bad, bad)
        #  Truoc day trang nap thu vien tu esm.sh: ma cua ben thu ba chay tren
        #  dung trang co o mat khau. Nay thu vien nam cung ten mien.
        check("B12 trang KHONG goi ra bat ky ten mien nao ben ngoai", not ngoai, ngoai)
        html_ra = open(os.path.join(OUT, "index.html"), encoding="utf-8").read()
        check("B13 khong con dau vet esm.sh trong index.html",
              "esm.sh" not in html_ra)
        #  Hai phep thu canh gac cho script-src 'self'. Chep ma nguoc vao the
        #  <script> noi tuyen, hoac them onclick="..." vao HTML, deu bi CSP chan
        #  THANG -- app chet lang, khong bao loi gi de thay. Bat o day thi hong
        #  lo ra luc chay test chu khong phai luc nguoi dung dang nhap.
        #  Quet tren ban DA BO CHU THICH. Chinh chu thich trong index.html co nhac
        #  den <script> noi tuyen va onclick="..." de canh bao nguoi sua file; quet
        #  ca chu thich thi phep thu bao hong vi doc dung loi canh bao cua no --
        #  do la do nhieu, khong phai loi that.
        ma_that = re.sub(r"<!--.*?-->", "", html_ra, flags=re.S)
        noi_tuyen = [m.group(0)[:60] for m in
                     re.finditer(r"<script(?![^>]*\bsrc\s*=)[^>]*>\s*\S", ma_that, re.I)]
        check("B20 index.html khong con the <script> noi tuyen nao", not noi_tuyen, noi_tuyen)
        tay_cam = [m.group(0) for m in re.finditer(
            r"\bon(click|change|input|submit|keydown|keyup|load|error|mousedown|"
            r"dragstart|dragover|drop)\s*=\s*[\"']", ma_that, re.I)]
        check("B20b index.html khong co handler on...= noi tuyen", not tay_cam, tay_cam)
        check("B14 thu vien nap duoc, co ham createClient",
              page.evaluate("typeof (window.supabase||{}).createClient") == "function")
        #  CSP chi co gia tri neu no THAT SU chan. Thu nap mot script tu ten mien
        #  khac va doi trinh duyet tu choi. Khong co phep thu nay thi mot CSP go
        #  sai cu nam im ma khong ai biet.
        #  Chot danh sach loi Console TRUOC khi thu B15. B15 co tinh gay ra mot
        #  vi pham CSP, va trinh duyet ghi vi pham do ra Console -- khong chot
        #  truoc thi phep thu "Console sach" se do vi chinh phep thu ben canh no.
        errs_truoc_b15 = list(errs)
        chan = page.evaluate("""() => new Promise(res => {
            const s = document.createElement('script');
            s.src = 'https://esm.sh/@supabase/supabase-js@2';
            s.onload  = () => res('NAP DUOC');
            s.onerror = () => res('BI CHAN');
            document.head.appendChild(s);
            setTimeout(() => res('HET GIO'), 8000);
        })""")
        check("B15 CSP chan that script tu ten mien ngoai", chan == "BI CHAN", chan)
        #  Phep thu B15 chi co nghia neu CSP that su co mat trong phan hoi. Khong
        #  co dong nay thi mot may chu quen gui header van cho B15 "dat", vi
        #  trinh duyet se chan script vi mot ly do khac han.
        csp = (resp.headers or {}).get("content-security-policy", "")
        check("B16 phan hoi co mang header Content-Security-Policy", bool(csp), dict(resp.headers))
        #  "script-src 'self'" nam trong chuoi la CHUA DU: no van dung khi CSP ghi
        #  "script-src 'self' 'unsafe-inline'". Phai tach rieng directive va doi no
        #  dung bang 'self', khong hon. 'unsafe-inline' lam mat gan het tac dung
        #  chong XSS cua CSP, va do chinh la thu da phai go bo o ban nay.
        dirs = {}
        for d in csp.split(";"):
            phan = d.strip().split()
            if phan:
                dirs[phan[0]] = phan[1:]
        check("B17 CSP cho script dung bang 'self', khong co 'unsafe-inline'",
              dirs.get("script-src") == ["'self'"], dirs.get("script-src"))
        #  style-src thi VAN con 'unsafe-inline', va day la han che da biet: trong
        #  index.html co 105 thuoc tinh style="..." (thanh tien do, vi tri thanh
        #  Gantt). Phep thu nay KHONG khang dinh la an toan -- no chot hien trang
        #  lai, de ngay nao go duoc thi sua o day va biet la minh da go that.
        check("B17b style-src van con 'unsafe-inline' (han che da biet, chua go)",
              "'unsafe-inline'" in dirs.get("style-src", []), dirs.get("style-src"))
        check("B18 CSP chi cho goi mang toi chinh minh va supabase.co",
              "connect-src 'self' https://*.supabase.co" in csp, csp)
        check("B11 console sach", not errs_truoc_b15, errs_truoc_b15)
        #  Va dung dong loi CSP do B15 gay ra: no PHAI co mat. Khong co nghia la
        #  trinh duyet chan script vi mot ly do khac, khong phai vi CSP.
        them = [e for e in errs if e not in errs_truoc_b15]
        check("B15b trinh duyet noi ro la CSP chan, khong phai ly do khac",
              any("Content Security Policy" in e for e in them), them)
        browser.close()

    print("\n" + "=" * 68)
    print(f"DAT {len(passed)} / HONG {len(failed)}")
    for f in failed:
        print("   HONG: " + f)
    sys.exit(1 if failed else 0)


main()
