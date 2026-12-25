import asyncio, hashlib, hmac, json, os, re, time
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
from sqlalchemy import case, create_engine, delete, select, update
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

load_dotenv()
TOKEN = os.getenv("BOT_TOKEN", "")
WEBAPP_URL = os.getenv("WEBAPP_URL", "").rstrip("/")
DEV = os.getenv("DEV_MODE") == "1"
ROOM_RE = re.compile(r"^[A-Za-z0-9_-]{1,48}$")
db_url = os.getenv("DATABASE_URL", "sqlite:///./shots.db")
db_url = re.sub(r"^postgres(ql)?://", "postgresql+psycopg://", db_url)
engine = create_engine(db_url, pool_pre_ping=True)
bot_username = ""


class Base(DeclarativeBase):
    pass


class Member(Base):
    __tablename__ = "members"
    id: Mapped[int] = mapped_column(primary_key=True)
    room: Mapped[str] = mapped_column(index=True)
    name: Mapped[str]
    emoji: Mapped[str]
    count: Mapped[int] = mapped_column(default=0)


Base.metadata.create_all(engine)
dp = Dispatcher()


def own_room(user_id: int) -> str:
    return hmac.new(TOKEN.encode(), str(user_id).encode(), hashlib.sha256).hexdigest()[:16]


@dp.message(CommandStart())
async def start(msg: Message, command: CommandObject):
    if msg.chat.type != "private":
        await msg.answer(f"Відкрийте мене в особистих: t.me/{bot_username}?start=go")
        return
    arg = command.args or ""
    room = arg if ROOM_RE.match(arg) and arg != "go" else own_room(msg.from_user.id)
    button = InlineKeyboardButton(
        text="🥂 Відкрити лічильник", web_app=WebAppInfo(url=f"{WEBAPP_URL}/?room={room}")
    )
    await msg.answer(
        "🎄 З наступаючим! Відкривайте застілля.\n"
        f"Запросити друзів: https://t.me/{bot_username}?start={room}",
        reply_markup=InlineKeyboardMarkup(inline_keyboard=[[button]]),
    )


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


def auth(x_init_data: str = Header("")):
    """Перевірка підпису Telegram WebApp initData."""
    if DEV:
        return
    data = dict(parse_qsl(x_init_data, keep_blank_values=True))
    received = data.pop("hash", "")
    check = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    secret = hmac.new(b"WebAppData", TOKEN.encode(), hashlib.sha256).digest()
    expected = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    age = time.time() - int(data.get("auth_date", "0"))
    if not TOKEN or not hmac.compare_digest(expected, received) or age > 7 * 86400:
        raise HTTPException(401, "Відкрийте застосунок через Telegram")


class Action(BaseModel):
    type: Literal["add", "delta", "delete", "reset", "toast"]
    id: int | None = None
    delta: Literal[-1, 1] = 1
    name: str = Field("", max_length=30)
    emoji: str = Field("🎅", max_length=8)


def state(db: Session, room: str):
    rows = db.scalars(
        select(Member).where(Member.room == room).order_by(Member.count.desc(), Member.id)
    )
    return {
        "bot": bot_username,
        "members": [{"id": m.id, "name": m.name, "emoji": m.emoji, "count": m.count} for m in rows],
    }


def check_room(room: str) -> str:
    if not ROOM_RE.match(room):
        raise HTTPException(400, "Невірна кімната")
    return room


@app.get("/api/rooms/{room}", dependencies=[Depends(auth)])
def get_room(room: str = Depends(check_room)):
    with Session(engine) as db:
        return state(db, room)


@app.post("/api/rooms/{room}", dependencies=[Depends(auth)])
def act(a: Action, room: str = Depends(check_room)):
    in_room = Member.room == room
    with Session(engine) as db:
        if a.type == "add":
            if not a.name.strip():
                raise HTTPException(422, "Вкажіть ім'я")
            db.add(Member(room=room, name=a.name.strip(), emoji=a.emoji))
        elif a.type == "delete":
            db.execute(delete(Member).where(in_room, Member.id == a.id))
        elif a.type == "reset":
            db.execute(update(Member).where(in_room).values(count=0))
        elif a.type == "toast":
            db.execute(update(Member).where(in_room).values(count=Member.count + 1))
        else:
            # атомарно, щоб одночасні натискання не губились
            new = Member.count + a.delta
            db.execute(update(Member).where(in_room, Member.id == a.id)
                       .values(count=case((new < 0, 0), else_=new)))
        db.commit()
        return state(db, room)


dist_candidates = [
    Path(__file__).resolve().parent / "dist",
    Path(__file__).resolve().parent.parent / "frontend" / "dist",
]
dist = next((p for p in dist_candidates if p.exists()), None)
if dist:
    app.mount("/", StaticFiles(directory=dist, html=True))
