"""Account and session storage shared by the portal and lab."""
import hashlib
import re
import secrets
import time

from fastapi import HTTPException, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse
from pydantic import BaseModel, Field

COOKIE = "ece_session"
LIFETIME = 7 * 86400
DEFAULT_ADMIN_EMAIL = "admin@gmail.com"
DEFAULT_ADMIN_PASSWORD = "admin123"


def schema(db, pk, postgres):
    db.execute(f"""CREATE TABLE IF NOT EXISTS members (
        id {pk}, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        password_hash TEXT NOT NULL, recovery_hash TEXT NOT NULL,
        admin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
        joined BIGINT NOT NULL,
        focus TEXT NOT NULL DEFAULT 'Embedded systems',
        bio TEXT NOT NULL DEFAULT '')""")
    for col, default in (("focus", "'Embedded systems'"), ("bio", "''")):
        if postgres:
            db.execute(f"ALTER TABLE members ADD COLUMN IF NOT EXISTS {col} TEXT NOT NULL DEFAULT {default}")
        elif not any(r["name"] == col for r in db.execute("PRAGMA table_info(members)")):
            db.execute(f"ALTER TABLE members ADD COLUMN {col} TEXT NOT NULL DEFAULT {default}")
    db.execute("""CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY, member_id INTEGER NOT NULL, expires BIGINT NOT NULL)""")
    for table in ("projects", "simulation_sessions"):
        if postgres:
            db.execute(f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS owner_id INTEGER DEFAULT 0 NOT NULL")
        elif not any(r["name"] == "owner_id" for r in db.execute(f"PRAGMA table_info({table})")):
            db.execute(f"ALTER TABLE {table} ADD COLUMN owner_id INTEGER DEFAULT 0 NOT NULL")
        db.execute(f"CREATE INDEX IF NOT EXISTS idx_{table}_owner ON {table}(owner_id)")
    if not db.execute("SELECT 1 FROM members WHERE email=?", (DEFAULT_ADMIN_EMAIL,)).fetchone():
        db.execute(
            """INSERT INTO members(email,name,password_hash,recovery_hash,admin,active,joined)
               VALUES(?,?,?,?,1,1,?) ON CONFLICT(email) DO NOTHING""",
            (
                DEFAULT_ADMIN_EMAIL,
                "Admin",
                password(DEFAULT_ADMIN_PASSWORD, secrets.token_hex(16)),
                digest(secrets.token_urlsafe(18)),
                int(time.time()),
            ),
        )


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def password(value, salt):
    return salt + ":" + hashlib.pbkdf2_hmac("sha256", value.encode(), bytes.fromhex(salt), 600000).hex()


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=256)
    name: str = Field(default="", max_length=64)
    recovery: str = Field(default="", max_length=128)
    setup: str = Field(default="", max_length=256)


class Status(BaseModel):
    active: bool


class ProfileUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    email: str = Field(min_length=3, max_length=254)
    focus: str = Field(default="Embedded systems", max_length=80)
    bio: str = Field(default="", max_length=300)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=6, max_length=256)


def install(app, connect, frontend, setup_key):
    def current(request):
        token = request.cookies.get(COOKIE)
        if token:
            with connect() as db:
                row = db.execute("""SELECT m.id,name,email,admin,joined,focus,bio FROM members m
                    JOIN sessions s ON s.member_id=m.id
                    WHERE token=? AND expires>? AND active=1""",
                    (digest(token), int(time.time()))).fetchone()
                if row:
                    return dict(row)

    @app.get("/")
    @app.get("/signup")
    @app.get("/login")
    @app.get("/forgot-password")
    @app.get("/admin")
    def portal(request: Request):
        if request.url.path == "/admin":
            member = current(request)
            if not member:
                return RedirectResponse("/login?next=admin")
            if not member["admin"]:
                return RedirectResponse("/workspace")
        return FileResponse(frontend / "portal.html", headers={"Cache-Control": "no-store"})

    @app.get("/workspace")
    @app.get("/index.html")
    def workspace(request: Request):
        member = current(request)
        if not member:
            return RedirectResponse("/login")
        html = (frontend / "index.html").read_text(encoding="utf-8-sig")
        return HTMLResponse(html.replace("<body>", f'<body data-member="{member["id"]}" data-admin="{member["admin"]}">'),
                            headers={"Cache-Control": "no-store"})

    @app.get("/account/me")
    def me(request: Request, response: Response):
        response.headers["Cache-Control"] = "no-store"
        return current(request)

    @app.patch("/account/profile")
    def update_profile(data: ProfileUpdate, request: Request, response: Response):
        member = current(request)
        if not member:
            raise HTTPException(401, "Log in to update your profile.")
        name = data.name.strip()
        email = data.email.strip().lower()
        focus = data.focus.strip() or "Embedded systems"
        bio = data.bio.strip()
        if not name:
            raise HTTPException(400, "Enter your name.")
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            raise HTTPException(400, "Enter a valid email address.")
        with connect() as db:
            conflict = db.execute(
                "SELECT id FROM members WHERE email=? AND id<>?",
                (email, member["id"]),
            ).fetchone()
            if conflict:
                raise HTTPException(409, "That email address is already in use.")
            db.execute(
                "UPDATE members SET name=?, email=?, focus=?, bio=? WHERE id=?",
                (name, email, focus, bio, member["id"]),
            )
            row = db.execute(
                "SELECT id,name,email,admin,joined,focus,bio FROM members WHERE id=?",
                (member["id"],),
            ).fetchone()
        response.headers["Cache-Control"] = "no-store"
        return dict(row)

    @app.post("/account/password")
    def change_password(data: PasswordChange, request: Request, response: Response):
        member = current(request)
        if not member:
            raise HTTPException(401, "Log in to change your password.")
        token_hash = digest(request.cookies.get(COOKIE, ""))
        with connect() as db:
            row = db.execute(
                "SELECT password_hash FROM members WHERE id=? AND active=1",
                (member["id"],),
            ).fetchone()
            if not row:
                raise HTTPException(401, "Account not found.")
            stored = row["password_hash"]
            if not secrets.compare_digest(password(data.current_password, stored.split(":")[0]), stored):
                raise HTTPException(400, "Current password is incorrect.")
            new_hash = password(data.new_password, secrets.token_hex(16))
            db.execute("UPDATE members SET password_hash=? WHERE id=?", (new_hash, member["id"]))
            db.execute(
                "DELETE FROM sessions WHERE member_id=? AND token<>?",
                (member["id"], token_hash),
            )
        response.headers["Cache-Control"] = "no-store"
        return {"ok": True}

    @app.post("/account/logout")
    def logout(request: Request, response: Response):
        with connect() as db:
            db.execute("DELETE FROM sessions WHERE token=?", (digest(request.cookies.get(COOKIE, "")),))
        response.delete_cookie(COOKIE)
        return {"ok": True}

    @app.post("/account/signup")
    @app.post("/account/login")
    @app.post("/account/forgot-password")
    def authenticate(data: Credentials, request: Request, response: Response):
        mode = request.url.path.split("/")[-1]
        email = data.email.strip().lower()
        if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
            raise HTTPException(400, "Enter a valid email address.")
        if mode != "login" and len(data.password) < 10:
            raise HTTPException(400, "Use at least 10 characters for your password.")
        now = int(time.time())
        code = secrets.token_urlsafe(18)
        with connect() as db:
            if mode == "signup":
                if not data.name.strip():
                    raise HTTPException(400, "Enter your name.")
                key = setup_key() if data.setup else ""
                admin = bool(key and secrets.compare_digest(key.encode(), data.setup.encode()))
                if data.setup and not admin:
                    raise HTTPException(403, "Check the administrator setup key.")
                row = db.execute("""INSERT INTO members(email,name,password_hash,recovery_hash,admin,joined)
                    VALUES(?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING RETURNING id""",
                    (email, data.name.strip(), password(data.password, secrets.token_hex(16)),
                     digest(code), int(admin), now)).fetchone()
                if not row:
                    raise HTTPException(409, "Email already registered. Try logging in.")
                uid = row[0]
                if admin:
                    claimed = db.execute("""INSERT INTO app_meta(key,value) VALUES('admin_setup',?)
                        ON CONFLICT(key) DO NOTHING RETURNING value""", (str(uid),)).fetchone()
                    if not claimed:
                        raise HTTPException(409, "Administrator setup is already complete.")
                    for table in ("projects", "simulation_sessions"):
                        db.execute(f"UPDATE {table} SET owner_id=? WHERE owner_id=0", (uid,))
            elif mode == "forgot-password":
                row = db.execute("""UPDATE members SET password_hash=?, recovery_hash=?
                    WHERE email=? AND recovery_hash=? AND active=1 RETURNING id""",
                    (password(data.password, secrets.token_hex(16)), digest(code), email,
                     digest(data.recovery.strip()))).fetchone()
                if not row:
                    raise HTTPException(400, "Check your email and recovery code or contact your administrator.")
                uid = row[0]
                db.execute("DELETE FROM sessions WHERE member_id=?", (uid,))
            else:
                row = db.execute("SELECT * FROM members WHERE email=? AND active=1", (email,)).fetchone()
                stored = row["password_hash"] if row else "00" * 16 + ":"
                if not secrets.compare_digest(password(data.password, stored.split(":")[0]), stored):
                    raise HTTPException(401, "Check your login details or contact your administrator.")
                uid = row["id"]
                if row["admin"]:
                    for table in ("projects", "simulation_sessions"):
                        db.execute(f"UPDATE {table} SET owner_id=? WHERE owner_id=0", (uid,))
            token = secrets.token_urlsafe(32)
            db.execute("DELETE FROM sessions WHERE expires<=? OR token=?",
                       (now, digest(request.cookies.get(COOKIE, ""))))
            db.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(token), uid, now + LIFETIME))
        response.set_cookie(COOKIE, token, max_age=LIFETIME, httponly=True,
                            secure=request.url.scheme == "https", samesite="lax")
        response.headers["Cache-Control"] = "no-store"
        return {"code": code if mode != "login" else None}

    @app.get("/api/admin/members")
    def members(response: Response):
        response.headers["Cache-Control"] = "no-store"
        with connect() as db:
            return [dict(row) for row in db.execute("""SELECT m.id,name,email,admin,active,joined,
                (SELECT COUNT(*) FROM projects WHERE owner_id=m.id) AS projects
                FROM members m ORDER BY joined DESC, id DESC""").fetchall()]

    @app.patch("/api/admin/members/{uid}")
    def access(uid: int, data: Status):
        with connect() as db:
            if not db.execute("UPDATE members SET active=? WHERE id=? AND admin=0 RETURNING id",
                              (int(data.active), uid)).fetchone():
                raise HTTPException(403, "Only regular member access can be changed.")
            if not data.active:
                db.execute("DELETE FROM sessions WHERE member_id=?", (uid,))
        return {"ok": True}

    return current
