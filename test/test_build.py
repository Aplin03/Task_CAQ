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
import os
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

#  Dung nhung thu nay duoc ra web, khong hon.
CHO_PHEP = {"index.html", "config.js", "logo.png", "favicon.png"}

passed, failed = [], []


def check(name, cond, detail=""):
    (passed if cond else failed).append(name)
    print(("  PASS  " if cond else "  FAIL  ") + name +
          (("   -> " + str(detail)) if detail and not cond else ""))


def serve():
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=OUT)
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
    co = set(os.listdir(OUT))
    check("B2 public/ chi co dung file duoc phep", co == CHO_PHEP,
          "thua/thieu: " + str(co ^ CHO_PHEP))
    check("B3 index.html giong het ban goc tung byte",
          sha(os.path.join(OUT, "index.html")) == sha(os.path.join(ROOT, "index.html")))
    for anh in ("logo.png", "favicon.png"):
        check(f"B3b {anh} giong ban goc tung byte",
              sha(os.path.join(OUT, anh)) == sha(os.path.join(ROOT, anh)))
    for cam in ("db", "test", "supabase", ".git", "config.example.js", "README.md"):
        check(f"B4 public/ khong chua {cam}", not os.path.exists(os.path.join(OUT, cam)))

    print("\n3. Mo ban deploy bang Chromium that")
    serve()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page()
        errs, bad = [], []
        page.on("console", lambda m: errs.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        page.on("response", lambda r: bad.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        page.goto(BASE + "/index.html", wait_until="networkidle")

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
        check("B11 console sach", not errs, errs)
        browser.close()

    print("\n" + "=" * 68)
    print(f"DAT {len(passed)} / HONG {len(failed)}")
    for f in failed:
        print("   HONG: " + f)
    sys.exit(1 if failed else 0)


main()
