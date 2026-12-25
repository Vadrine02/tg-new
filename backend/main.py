import asyncio, hashlib, hmac, json, os, re, secrets, time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from urllib.parse import parse_qsl

from aiogram import Bot, Dispatcher
from aiogram.filters import CommandObject, CommandStart
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, Message, WebAppInfo
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import BigInteger, ForeignKey, UniqueConstraint, case, create_engine, delete, select, update
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

load_dotenv()
TOKEN = os.getenv("BOT_TOKEN", "")
WEBAPP_URL = os.getenv("WEBAPP_URL", "").rstrip("/")
DEV = os.getenv("DEV_MODE") == "1"
db_url = os.getenv("DATABASE_URL", "sqlite:///./shots.db")
db_url = re.sub(r"^postgres(ql)?://", "postgresql+psycopg://", db_url)
engine = create_engine(db_url, pool_pre_ping=True)
bot_username = ""


class Base(DeclarativeBase):
    pass


class Table(Base):
    __tablename__ = "tables"
    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(unique=True)
    title: Mapped[str]
    owner_id: Mapped[int] = mapped_column(BigInteger)


class TableMember(Base):
    __tablename__ = "table_members"
    __table_args__ = (UniqueConstraint("table_id", "user_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    table_id: Mapped[int] = mapped_column(ForeignKey("tables.id"), index=True)
    user_id: Mapped[int] = mapped_column(BigInteger, index=True)
    name: Mapped[str]
    role: Mapped[str]


class TableInvite(Base):
    __tablename__ = "table_invites"
    token: Mapped[str] = mapped_column(primary_key=True)
    table_id: Mapped[int] = mapped_column(ForeignKey("tables.id"), index=True)
    role: Mapped[str]
    expires_at: Mapped[int]
    uses: Mapped[int] = mapped_column(default=0)
    max_uses: Mapped[int] = mapped_column(default=20)


class Member(Base):
    __tablename__ = "counters"
    id: Mapped[int] = mapped_column(primary_key=True)
    table_id: Mapped[int] = mapped_column(ForeignKey("tables.id"), index=True)
    name: Mapped[str]
    emoji: Mapped[str]
    count: Mapped[int] = mapped_column(default=0)


Base.metadata.create_all(engine)
dp = Dispatcher()


def membership(db: Session, table_id: int, user_id: int, *roles: str) -> TableMember:
    m = db.scalar(select(TableMember).where(
        TableMember.table_id == table_id, TableMember.user_id == user_id))
    if not m or (roles and m.role not in roles):
        raise HTTPException(403, "Немає доступу")
    return m


def accept(token: str, user_id: int, name: str) -> int:
    with Session(engine) as db:
        inv = db.get(TableInvite, token)
        if not inv:
            raise HTTPException(404, "Запрошення недійсне")
        # хто вже за столом, зберігає свою роль і не витрачає запрошення
        if db.scalar(select(TableMember.id).where(
                TableMember.table_id == inv.table_id, TableMember.user_id == user_id)):
            return inv.table_id
        used = db.execute(update(TableInvite).where(
            TableInvite.token == token, TableInvite.uses < TableInvite.max_uses,
            TableInvite.expires_at > time.time()).values(uses=TableInvite.uses + 1))
        if not used.rowcount:
            raise HTTPException(410, "Запрошення прострочене або вичерпане")
        table_id = inv.table_id
        db.add(TableMember(table_id=table_id, user_id=user_id, name=name, role=inv.role))
        db.commit()
        return table_id


@dp.message(CommandStart())
async def start(msg: Message, command: CommandObject):
    if msg.chat.type != "private":
        await msg.answer(f"Відкрийте мене в особистих: t.me/{bot_username}")
        return
    url, text = f"{WEBAPP_URL}/", "🎄 З наступаючим! Ось ваші столи."
    arg = command.args or ""
    if arg.startswith("inv_"):
        try:
            table_id = accept(arg[4:], msg.from_user.id, msg.from_user.first_name)
            url, text = f"{url}?table={table_id}", "🥂 Ви за столом!"
        except HTTPException as e:
            text = e.detail
    button = InlineKeyboardButton(text="Відкрити лічильник", web_app=WebAppInfo(url=url))
    await msg.answer(text, reply_markup=InlineKeyboardMarkup(inline_keyboard=[[button]]))


@asynccontextmanager
async def lifespan(_: FastAPI):
    global bot_username
    bot = task = None
    if TOKEN:
        bot = Bot(TOKEN)
        bot_username = (await bot.get_me()).username
        task = asyncio.create_task(dp.start_polling(bot, handle_signals=False))
    yield
    if task:
        await dp.stop_polling()
        await task
        await bot.session.close()


app = FastAPI(lifespan=lifespan)


def auth(x_init_data: str = Header(""), x_dev_user_id: int | None = Header(None)):
    """Повертає (user_id, ім'я) з перевіреного initData."""
    if DEV and x_dev_user_id:
        return x_dev_user_id, f"Dev {x_dev_user_id}"
    data = dict(parse_qsl(x_init_data, keep_blank_values=True))
    received = data.pop("hash", "")
    check = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    secret = hmac.new(b"WebAppData", TOKEN.encode(), hashlib.sha256).digest()
    expected = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    age = time.time() - int(data.get("auth_date", "0"))
    if not TOKEN or not hmac.compare_digest(expected, received) or age > 86400:
        raise HTTPException(401, "Відкрийте застосунок через Telegram")
    user = json.loads(data["user"])
    return user["id"], user.get("first_name", "Гість")


class Action(BaseModel):
    type: Literal["add", "delta", "delete", "reset", "toast"]
    id: int | None = None
    delta: Literal[-1, 1] = 1
    name: str = Field("", max_length=30)
    emoji: str = Field("🎅", max_length=8)


class NewTable(BaseModel):
    title: str = Field(min_length=1, max_length=40)


class Role(BaseModel):
    role: Literal["editor", "viewer"]


def state(db: Session, table_id: int, user_id: int):
    me = membership(db, table_id, user_id)
    rows = db.scalars(select(Member).where(Member.table_id == table_id)
                      .order_by(Member.count.desc(), Member.id))
    users = db.scalars(select(TableMember).where(TableMember.table_id == table_id)) if me.role == "owner" else []
    return {
        "title": db.get(Table, table_id).title,
        "role": me.role,
        "bot": bot_username,
        "members": [{"id": m.id, "name": m.name, "emoji": m.emoji, "count": m.count} for m in rows],
        "users": [{"id": u.user_id, "name": u.name, "role": u.role} for u in users],
    }


@app.get("/api/tables")
def tables(user=Depends(auth)):
    with Session(engine) as db:
        rows = db.execute(select(Table.id, Table.title, TableMember.role)
                          .join(TableMember, TableMember.table_id == Table.id)
                          .where(TableMember.user_id == user[0]).order_by(Table.id.desc()))
        return [dict(r._mapping) for r in rows]


@app.post("/api/tables")
def create_table(body: NewTable, user=Depends(auth)):
    with Session(engine) as db:
        t = Table(code=secrets.token_hex(4), title=body.title, owner_id=user[0])
        db.add(t)
        db.flush()
        db.add(TableMember(table_id=t.id, user_id=user[0], name=user[1], role="owner"))
        db.commit()
        return {"id": t.id}


@app.get("/api/tables/{table_id}")
def get_table(table_id: int, user=Depends(auth)):
    with Session(engine) as db:
        return state(db, table_id, user[0])


@app.post("/api/tables/{table_id}/action")
def act(table_id: int, a: Action, user=Depends(auth)):
    here = Member.table_id == table_id
    with Session(engine) as db:
        membership(db, table_id, user[0], "owner", "editor")
        if a.type == "add":
            if not a.name.strip():
                raise HTTPException(422, "Вкажіть ім'я")
            db.add(Member(table_id=table_id, name=a.name.strip(), emoji=a.emoji))
        elif a.type == "delete":
            db.execute(delete(Member).where(here, Member.id == a.id))
        elif a.type == "reset":
            db.execute(update(Member).where(here).values(count=0))
        elif a.type == "toast":
            db.execute(update(Member).where(here).values(count=Member.count + 1))
        else:
            new = Member.count + a.delta
            db.execute(update(Member).where(here, Member.id == a.id)
                       .values(count=case((new < 0, 0), else_=new)))
        db.commit()
        return state(db, table_id, user[0])


@app.post("/api/tables/{table_id}/invites")
def invite(table_id: int, body: Role, user=Depends(auth)):
    with Session(engine) as db:
        membership(db, table_id, user[0], "owner")
        token = secrets.token_urlsafe(16)
        db.add(TableInvite(token=token, table_id=table_id, role=body.role,
                           expires_at=int(time.time()) + 86400))
        db.commit()
        return {"token": token}


@app.post("/api/invites/{token}/accept")
def accept_invite(token: str, user=Depends(auth)):
    return {"id": accept(token, *user)}


def manage(table_id: int, target: int, owner: int, role: str | None):
    with Session(engine) as db:
        membership(db, table_id, owner, "owner")
        m = membership(db, table_id, target, "editor", "viewer")
        # відкликаємо посилання, щоб ними не повернули забрані права
        old = delete(TableInvite).where(TableInvite.table_id == table_id)
        if role:
            m.role = role
            if role == "viewer":
                db.execute(old.where(TableInvite.role == "editor"))
        else:
            db.delete(m)
            db.execute(old)
        db.commit()
        return state(db, table_id, owner)


@app.patch("/api/tables/{table_id}/users/{user_id}")
def set_role(table_id: int, user_id: int, body: Role, user=Depends(auth)):
    return manage(table_id, user_id, user[0], body.role)


@app.delete("/api/tables/{table_id}/users/{user_id}")
def remove_user(table_id: int, user_id: int, user=Depends(auth)):
    return manage(table_id, user_id, user[0], None)


dist = Path(__file__).parent.parent / "frontend" / "dist"
if dist.exists():
    app.mount("/", StaticFiles(directory=dist, html=True))
