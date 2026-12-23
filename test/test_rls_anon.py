# -*- coding: utf-8 -*-
"""Nguoi la cam anon key thi thay duoc gi?

Day la cau hoi quan trong nhat cua mot repo cong khai. anon key nam trong trinh
duyet cua MOI nguoi dung, ai mo F12 cung chep duoc. Thu duy nhat dung giua key do
va du lieu cua phong la RLS.

Bo thu nay goi THANG REST API cua Supabase — khong qua trinh duyet, khong qua
index.html — voi dung mot anon key va KHONG co token dang nhap nao. Moi bang phai
tra ve rong. Tra ve du lieu = LO HONG, khong phai "tinh nang".

Doc url + anonKey tu config.js. Khong ghi gi len database (tru 1 phep thu INSERT
PHAI BI TU CHOI; neu no thanh cong thi do chinh la lo hong can biet).

Chay:  python test\\test_rls_anon.py
"""
import io
import json
import os
import re
import sys
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CFG = os.path.join(ROOT, "config.js")

TABLES = ["tasks", "people", "objectives", "task_events", "departments", "blocks"]

passed, failed, holes = [], [], []


def check(name, cond, detail="", hole=False):
    if cond:
        passed.append(name)
        print("  PASS  " + name)
    else:
        failed.append(name)
        if hole:
            holes.append(name)
        print("  FAIL  " + name + (("   -> " + str(detail)[:300]) if detail else ""))


def read_cfg():
    if not os.path.exists(CFG):
        sys.exit("Khong thay config.js. Copy config.example.js thanh config.js roi dien url + anonKey.")
    src = io.open(CFG, encoding="utf-8").read()
    #  Nhan CA HAI dang nhay. config.js go tay dung nhay don, con ban do
    #  build.js sinh ra — dung ban DANG DUOC DEPLOY — la JSON nen dung nhay kep.
    #  Regex cu chi doc duoc dang go tay, tuc la bo thu KHONG doc noi chinh cai
    #  file that su chay tren may chu. Khoa ten nhom de nhay mo va nhay dong
    #  phai cung loai, khong khop cheo. Ten khoa cung co the nam trong nhay
#  (dang JSON: "url": "..."), nen phai cho phep nhay quanh ca ten khoa.
    u = re.search(r"""["']?\burl\b["']?\s*:\s*(?P<q1>["'])(.*?)(?P=q1)""", src)
    k = re.search(r"""["']?\banonKey\b["']?\s*:\s*(?P<q2>["'])(.*?)(?P=q2)""", src)
    if not u or not u.group(2):
        sys.exit("config.js chua co url.")
    if not k or not k.group(2):
        sys.exit("config.js chua co anonKey. Dan anon key vao roi chay lai.\n"
                 "Supabase -> Project Settings -> API -> anon / public.")
    key = k.group(2)
    if key.count(".") == 2:
        try:
            import base64
            pad = lambda s: s + "=" * (-len(s) % 4)
            body = json.loads(base64.urlsafe_b64decode(pad(key.split(".")[1])))
            role = body.get("role")
            if role and role != "anon":
                sys.exit(f"DUNG LAI: key trong config.js co role = '{role}', khong phai 'anon'.\n"
                         "service_role key bo qua sach RLS. Khong bao gio dat no vao trinh duyet.")
        except SystemExit:
            raise
        except Exception:
            pass
    return u.group(2).rstrip("/"), key


def req(url, key=None, method="GET", body=None, extra=None):
    r = urllib.request.Request(url, method=method)
    if key:
        r.add_header("apikey", key)
        r.add_header("Authorization", "Bearer " + key)
    if body is not None:
        r.add_header("Content-Type", "application/json")
        r.data = json.dumps(body).encode()
    for h, v in (extra or {}).items():
        r.add_header(h, v)
    try:
        with urllib.request.urlopen(r, timeout=25) as resp:
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:
        return 0, str(e)


def main():
    base, key = read_cfg()
    api = base + "/rest/v1"
    print(f"Du an: {base}")
    print(f"anon key: {key[:12]}…{key[-6:]}  (dai {len(key)})")

    print("\nA. Khong co key — cua ngoai phai tu choi")
    for t in TABLES:
        code, body = req(f"{api}/{t}?select=*&limit=1")
        check(f"A/{t} tu choi khi khong co key", code in (401, 403), f"HTTP {code} :: {body[:120]}")

    print("\nB. CO anon key, KHONG dang nhap — moi bang phai RONG (day la RLS)")
    for t in TABLES:
        code, body = req(f"{api}/{t}?select=*&limit=5", key)
        if code in (401, 403):
            check(f"B/{t} bi chan thang", True)
            continue
        try:
            rows = json.loads(body)
        except Exception:
            check(f"B/{t} tra ve JSON doc duoc", False, f"HTTP {code} :: {body[:160]}")
            continue
        n = len(rows) if isinstance(rows, list) else -1
        check(f"B/{t} khong lo dong nao", n == 0,
              f"HTTP {code} — LO {n} DONG: {body[:240]}", hole=True)

    print("\nC. CO anon key — dem that su co bao nhieu dong (Prefer: count)")
    for t in ["tasks", "people"]:
        code, body = req(f"{api}/{t}?select=id", key,
                         extra={"Prefer": "count=exact", "Range": "0-0"})
        check(f"C/{t} dem ra 0 hoac bi chan", code in (401, 403, 416) or body.strip() in ("[]", ""),
              f"HTTP {code} :: {body[:200]}", hole=(code == 200 and body.strip() not in ("[]", "")))

    print("\nD. CO anon key — GHI phai bi tu choi")
    code, body = req(f"{api}/tasks", key, method="POST",
                     body={"code": "T-XXX-ANON-PROBE", "dept_id": "d1",
                           "title": "phep thu anon KHONG duoc phep ghi"})
    check("D/insert tasks bi tu choi", code in (401, 403, 400, 404),
          f"HTTP {code} :: {body[:240]}", hole=(code in (200, 201)))
    if code in (200, 201):
        print("     !! DA GHI DUOC. Xoa ngay dong co code = 'T-XXX-ANON-PROBE' trong bang tasks.")

    code, body = req(f"{api}/people", key, method="POST",
                     body={"dept_id": "d1", "username": "anonprobe", "full_name": "phep thu anon"})
    check("D/insert people bi tu choi", code in (401, 403, 400, 404),
          f"HTTP {code} :: {body[:240]}", hole=(code in (200, 201)))

    code, body = req(f"{api}/tasks?code=eq.T-001", key, method="PATCH", body={"progress": 99})
    ok = code in (401, 403, 404) or (code in (200, 204) and body.strip() in ("", "[]"))
    check("D/update tasks khong dung toi dong nao", ok, f"HTTP {code} :: {body[:240]}",
          hole=(code in (200, 204) and body.strip() not in ("", "[]")))

    print("\nE. CO anon key — khong doc duoc bang he thong")
    code, body = req(f"{api}/users?select=*&limit=1", key)
    check("E/auth.users khong lo ra qua REST", code in (401, 403, 404, 400),
          f"HTTP {code} :: {body[:200]}", hole=(code == 200 and body.strip() not in ("[]", "")))

    print("\nF. Cau hinh Auth — nguoi la co tu tao duoc tai khoan khong")
    code, body = req(base + "/auth/v1/settings", key)
    if code != 200:
        check("F/doc duoc cau hinh auth", False, f"HTTP {code} :: {body[:200]}")
    else:
        s = json.loads(body)
        # disable_signup = false nghia la BAT KY AI cam anon key cung goi duoc
        # /auth/v1/signup va tao mot dong trong auth.users cua du an. Nguoi do khong
        # doc duoc viec/nhan su (in_my_scope coalesce ve false), nhung:
        #   · blocks/departments de "using (true)" thi ho doc sach ten phong ban
        #     -> ap db/patch-01-siet-doc-phong-khoi.sql
        #   · ho van bom rac vao auth.users va dot han ngach gui mail xac nhan
        # README noi "khong co tu dang ky" — phai dung voi cau hinh that.
        check("F/tu dang ky da TAT", s.get("disable_signup") is True,
              "disable_signup = {} -> Dashboard: Authentication > Sign In/Providers > Email "
              "> tat 'Allow new users to sign up'".format(s.get("disable_signup")))
        check("F/khong bat dang nhap an danh", s.get("external", {}).get("anonymous_users") is False,
              s.get("external", {}).get("anonymous_users"))
        ext = s.get("external", {})
        on = [k for k, v in ext.items() if v is True and k not in ("email",)]
        check("F/khong bat nha cung cap dang nhap ngoai nao", not on, on)

    print("\n" + "=" * 70)
    print(f"DAT {len(passed)} / HONG {len(failed)}")
    for f in failed:
        print("   HONG: " + f)
    if holes:
        print("\n  *** LO HONG RLS — anon key doc/ghi duoc du lieu that: ***")
        for h in holes:
            print("      " + h)
        print("  Sua o db/schema.sql (muc 6 POLICY), khong phai o index.html.")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
