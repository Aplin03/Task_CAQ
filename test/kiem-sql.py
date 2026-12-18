# -*- coding: utf-8 -*-
"""Soi cac file db/*.sql tim bien PL/pgSQL trung ten cot.

TAI SAO CAN:
    Trong PL/pgSQL ten bien KHONG phan biet hoa thuong, nen `declare EMAIL text`
    tao ra bien ten `email` — trung ten cot `email` cua people va auth.users.
    Luc do `where lower(email) = lower(EMAIL)` thanh mo ho va Postgres dung
    thang: "column reference email is ambiguous" (mac dinh
    plpgsql.variable_conflict = error).

    Loi nay khong lo ra khi doc code, chi lo khi chay. Ma chay thi phai chay
    tren database that. Day la cach bat no truoc khi toi do.

CHAY:
    python -I test/kiem-sql.py <thu-muc-goc>
"""
import pathlib
import re
import sys

#  Cot cua auth.users — bang cua Supabase, khong co trong schema.sql nen liet ke tay.
AUTH_USERS = {
    "id", "aud", "role", "email", "encrypted_password", "email_confirmed_at",
    "invited_at", "confirmation_token", "confirmation_sent_at", "recovery_token",
    "recovery_sent_at", "last_sign_in_at", "raw_app_meta_data", "raw_user_meta_data",
    "is_super_admin", "created_at", "updated_at", "phone", "phone_confirmed_at",
    "banned_until", "deleted_at", "is_anonymous", "instance_id",
}

TU_KHOA = {"constraint", "primary", "foreign", "unique", "check", "exclude"}


def doc_ten_cot(schema: str) -> set:
    """Rut ten cot tu cac cau create table trong schema.sql."""
    cot = set(AUTH_USERS)
    for m in re.finditer(r"create table if not exists public\.(\w+)\s*\((.*?)\n\);",
                         schema, re.S):
        for dong in m.group(2).split("\n"):
            dong = dong.strip()
            if not dong or dong.startswith("--"):
                continue
            g = re.match(r"([a-z_][a-z0-9_]*)\s", dong)
            if g and g.group(1) not in TU_KHOA:
                cot.add(g.group(1))
    for m in re.finditer(r"add column if not exists (\w+)", schema):
        cot.add(m.group(1))
    return cot


def soi(goc: pathlib.Path) -> int:
    schema = (goc / "db" / "schema.sql").read_text(encoding="utf-8")
    cot = doc_ten_cot(schema)
    print(f"Doi chieu voi {len(cot)} ten cot.\n")

    hong = 0
    for f in sorted((goc / "db").glob("*.sql")):
        s = f.read_text(encoding="utf-8")
        #  Chi soi ben trong khoi `declare ... begin` cua do $$ ... $$.
        for blk in re.finditer(r"\bdeclare\b(.*?)\bbegin\b", s, re.S | re.I):
            dau = s[:blk.start()].count("\n") + 1
            for i, dong in enumerate(blk.group(1).split("\n")):
                d = dong.strip()
                if not d or d.startswith("--"):
                    continue
                g = re.match(r"([A-Za-z_][A-Za-z0-9_]*)\s+(constant\s+)?[a-z]", d)
                if not g:
                    continue
                ten = g.group(1)
                if ten.lower() in cot:
                    hong += 1
                    print(f"  DUNG DO  {f.name}:{dau + i + 1}")
                    print(f"           bien '{ten}' trung ten cot '{ten.lower()}'")
                    print(f"           -> doi ten bien, vi du '{ten}_TK'\n")
    if hong:
        print(f"HONG {hong} cho. Cac file nay se do khi chay tren Postgres.")
    else:
        print("DAT — khong co bien nao trung ten cot.")
    return hong


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    goc = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    sys.exit(1 if soi(goc) else 0)
