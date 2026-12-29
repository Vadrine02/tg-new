import asyncio, hashlib, hmac, json, os, re, secrets, time
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import parse_qsl

from aiogram import Bot, Dispatcher
from aiogram.filters import CommandObject, CommandStart
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, Message, WebAppInfo
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import (JSON, BigInteger, ForeignKey, UniqueConstraint, create_engine, delete, event,
                        func, inspect, select, text, update)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from trivia import BLITZ, ESTIMATES, FACTS

load_dotenv()
TOKEN = os.getenv("BOT_TOKEN", "")
WEBAPP_URL = os.getenv("WEBAPP_URL", "").rstrip("/")
DEV = os.getenv("DEV_MODE") == "1"
db_url = os.getenv("DATABASE_URL", "sqlite:///./shots.db")
db_url = re.sub(r"^postgres(ql)?://", "postgresql+psycopg://", db_url)
DEFAULTS = {"vodka": 50, "wine": 150, "beer": 500, "cocktail": 100, "water": 0}
Drink = Literal["vodka", "wine", "beer", "cocktail", "water"]
Ml = Annotated[int, Field(ge=0, le=1500)]
ABV = {"vodka": 40.0, "wine": 12.0, "beer": 5.0, "cocktail": 14.0, "water": 0.0}
Abv = Annotated[float, Field(ge=0, le=100, allow_inf_nan=False)]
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
    drink_volumes_ml: Mapped[dict | None] = mapped_column(JSON().with_variant(JSONB, "postgresql"))
    drink_abv_percent: Mapped[dict | None] = mapped_column(JSON().with_variant(JSONB, "postgresql"))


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


class Pour(Base):
    """Одна порція: мл фіксуються в момент нарахування."""
    __tablename__ = "pours"
    id: Mapped[int] = mapped_column(primary_key=True)
    member_id: Mapped[int] = mapped_column(ForeignKey("counters.id"), index=True)
    drink_key: Mapped[str]
    ml: Mapped[int]  # volume_ml порції
    abv_percent: Mapped[float | None]
    pure_alcohol_ml: Mapped[float | None]


class TableGame(Base):
    __tablename__ = "table_games"
    id: Mapped[int] = mapped_column(primary_key=True)
    table_id: Mapped[int] = mapped_column(ForeignKey("tables.id"), index=True)
    game_type: Mapped[str]
    player1_id: Mapped[int] = mapped_column(BigInteger)
    player2_id: Mapped[int | None] = mapped_column(BigInteger)
    turn_user_id: Mapped[int | None] = mapped_column(BigInteger)
    status: Mapped[str] = mapped_column(default="waiting")
    winner_id: Mapped[int | None] = mapped_column(BigInteger)
    state_json: Mapped[dict] = mapped_column(JSON().with_variant(JSONB, "postgresql"))
    version: Mapped[int] = mapped_column(default=1)
    awarded: Mapped[bool] = mapped_column(default=False)
    rematch_id: Mapped[int | None]
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


def abv_of(custom: dict | None) -> dict:
    return {**ABV, **(custom or {})}


@event.listens_for(Pour, "before_insert")
def fix_alcohol(_, connection, pour):
    """Міцність фіксується в порції для всіх способів нарахування."""
    custom = connection.scalar(select(Table.drink_abv_percent).join(Member, Member.table_id == Table.id)
                               .where(Member.id == pour.member_id))
    pour.abv_percent = abv_of(custom)[pour.drink_key]
    pour.pure_alcohol_ml = round(pour.ml * pour.abv_percent / 100, 2)


def migrate():
    Base.metadata.create_all(engine)
    if "drink_volumes_ml" not in {c["name"] for c in inspect(engine).get_columns("tables")}:
        kind = "JSONB" if engine.dialect.name == "postgresql" else "JSON"
        with engine.begin() as conn:
            conn.execute(text(f"ALTER TABLE tables ADD COLUMN drink_volumes_ml {kind}"))
    # колонки міцності для вже наявних баз
    json_type = "JSONB" if engine.dialect.name == "postgresql" else "JSON"
    for table, column, kind in (("tables", "drink_abv_percent", json_type),
                                ("pours", "abv_percent", "FLOAT"), ("pours", "pure_alcohol_ml", "FLOAT")):
        if column not in {c["name"] for c in inspect(engine).get_columns(table)}:
            with engine.begin() as conn:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {kind}"))
    # старі порції рахуємо за стандартною міцністю
    with engine.begin() as conn:
        for key, abv in ABV.items():
            conn.execute(text("UPDATE pours SET abv_percent = :a, pure_alcohol_ml = "
                              "round(CAST(ml * :a / 100.0 AS numeric), 2) "
                              "WHERE drink_key = :k AND abv_percent IS NULL"), {"a": abv, "k": key})
    # старі лічильники стають порціями горілки по 50 мл
    with Session(engine) as db:
        for m in db.scalars(select(Member).where(Member.count > 0).with_for_update()):
            db.add_all([Pour(member_id=m.id, drink_key="vodka", ml=50) for _ in range(m.count)])
            m.count = 0
        db.commit()


migrate()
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
    drink_key: Drink = "vodka"
    ml: Ml | None = None


class Volumes(BaseModel):
    volumes: dict[Drink, Ml] = {}
    abv: dict[Drink, Abv] = {}


def volumes_of(t: Table) -> dict:
    return {**DEFAULTS, **(t.drink_volumes_ml or {})}


class NewTable(BaseModel):
    title: str = Field(min_length=1, max_length=40)


class Role(BaseModel):
    role: Literal["editor", "viewer"]


def state(db: Session, table_id: int, user_id: int):
    me = membership(db, table_id, user_id)
    stats = {m.id: {"id": m.id, "name": m.name, "emoji": m.emoji, "total_count": 0, "total_ml": 0, "pure_alcohol_ml": 0,
                    "drinks": {k: {"count": 0, "ml": 0, "pure_alcohol_ml": 0} for k in DEFAULTS}}
             for m in db.scalars(select(Member).where(Member.table_id == table_id).order_by(Member.id))}
    rows = db.execute(select(Pour.member_id, Pour.drink_key, func.count(), func.sum(Pour.ml), func.sum(Pour.pure_alcohol_ml))
                      .join(Member, Member.id == Pour.member_id).where(Member.table_id == table_id)
                      .group_by(Pour.member_id, Pour.drink_key))
    for member_id, key, n, ml, pure in rows:
        m = stats[member_id]
        m["drinks"][key] = {"count": n, "ml": ml, "pure_alcohol_ml": round(pure or 0, 2)}
        m["pure_alcohol_ml"] = round(m["pure_alcohol_ml"] + (pure or 0), 2)
        if key != "water":  # вода не йде в загальний рахунок
            m["total_count"] += n
            m["total_ml"] += ml
    users = db.scalars(select(TableMember).where(TableMember.table_id == table_id)) if me.role == "owner" else []
    return {
        "title": db.get(Table, table_id).title,
        "volumes": volumes_of(db.get(Table, table_id)),
        "abv": abv_of(db.get(Table, table_id).drink_abv_percent),
        "role": me.role,
        "bot": bot_username,
        "members": list(stats.values()),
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
        ml = a.ml if a.ml is not None else volumes_of(db.get(Table, table_id))[a.drink_key]
        ids = select(Member.id).where(here)
        if a.type == "add":
            if not a.name.strip():
                raise HTTPException(422, "Вкажіть ім'я")
            db.add(Member(table_id=table_id, name=a.name.strip(), emoji=a.emoji))
        elif a.type == "delete":
            db.execute(delete(Pour).where(Pour.member_id == a.id, Pour.member_id.in_(ids)))
            db.execute(delete(Member).where(here, Member.id == a.id))
        elif a.type == "reset":
            db.execute(delete(Pour).where(Pour.member_id.in_(ids)))
        elif a.type == "toast":
            db.add_all([Pour(member_id=i, drink_key=a.drink_key, ml=ml) for i in db.scalars(ids)])
        elif db.scalar(ids.where(Member.id == a.id)):
            if a.delta == 1:
                db.add(Pour(member_id=a.id, drink_key=a.drink_key, ml=ml))
            else:  # прибираємо останню порцію цього напою разом з її мл
                last = select(func.max(Pour.id)).where(
                    Pour.member_id == a.id, Pour.drink_key == a.drink_key).scalar_subquery()
                db.execute(delete(Pour).where(Pour.id == last))
        db.commit()
        return state(db, table_id, user[0])


@app.patch("/api/tables/{table_id}/drink-volumes")
def set_volumes(table_id: int, body: Volumes, user=Depends(auth)):
    with Session(engine) as db:
        membership(db, table_id, user[0], "owner", "editor")
        t = db.get(Table, table_id)
        t.drink_volumes_ml = {**volumes_of(t), **body.volumes}
        t.drink_abv_percent = {**abv_of(t.drink_abv_percent), **body.abv}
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


class NewGame(BaseModel):
    game_type: Literal["tictactoe", "checkers", "chess", "rps", "revolver", "math", "battleship", "estimate_duel", "hot_potato", "click_duel", "jenga_tower", "fast_sort"]


class Move(BaseModel):
    state: dict = {}
    action: Literal["", "place_ships", "fire", "submit_guess", "pass",
                    "tap", "pull_block", "submit_sorted"] = ""
    block_type: Literal["", "safe", "risky", "fragile"] = ""
    numbers: list[int] = Field([], max_length=8)
    guess: float | None = Field(None, ge=-1e12, le=1e12, allow_inf_nan=False)
    ships: list[list[int]] = Field([], max_length=6)
    row: int = -1
    col: int = -1
    expected_version: int
    finished: bool = False
    draw: bool = False
    keep_turn: bool = False  # ланцюжкове биття в шашках


class Award(BaseModel):
    member_id: int
    drink_key: Drink
    ml: Ml


def arm() -> dict:
    return {"explode_at": time.time() + 12 + secrets.randbelow(24), "question": secrets.choice(BLITZ), "exploded": False}


def started(kind: str) -> dict:
    """Стан ігор, у яких відлік починається, коли приєднались обидва."""
    if kind == "hot_potato":
        return arm()
    return {"go_at": time.time() + 2 + secrets.randbelow(4001) / 1000, "reason": None, "reaction_ms": None}


def new_state(kind: str) -> dict:
    if kind == "click_duel":
        return {"go_at": None, "reason": None, "reaction_ms": None}
    if kind == "jenga_tower":
        return {"threshold": 65 + secrets.randbelow(36), "instability": 0, "turns": 0, "scores": [0, 0], "fell": False}
    if kind == "fast_sort":
        return {"numbers": secrets.SystemRandom().sample(range(1, 100), 6 + secrets.randbelow(3))}
    if kind == "estimate_duel":
        return {"q": secrets.randbelow(len(ESTIMATES)), "guesses": {}}
    if kind == "hot_potato":
        return {"explode_at": None, "question": "", "exploded": False}
    if kind == "battleship":
        return {"phase": "setup", "p1_ready": False, "p2_ready": False, "p1_ships": [], "p2_ships": [],
                "p1_shots": [], "p2_shots": [], "last": None}
    if kind == "rps":
        return {"score": [0, 0], "picks": {}, "last": None}
    if kind == "revolver":
        return {"bullet": secrets.randbelow(6), "shots": 0}
    if kind == "math":
        a, b, c = (secrets.randbelow(n) + 3 for n in (20, 9, 30))
        x = a * b - c
        options = sorted([x, x + b, x - a, x + 13])
        return {"text": f"{a} × {b} − {c}", "options": options, "answer": x}
    if kind == "tictactoe":
        return {"board": [None] * 9}
    if kind == "chess":
        return {"fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"}
    cells = [{"c": int(i < 32), "k": False} if (i // 8 + i % 8) % 2 and not 24 <= i < 40 else None
             for i in range(64)]
    return {"b": cells, "turn": 0, "dead": [], "chain": None}


def sea_view(g: TableGame, user_id: int | None) -> dict:
    """Кораблі суперника не віддаємо: лише влучання та вже потоплені."""
    s = g.state_json
    view = {"phase": s["phase"], "ready": [s["p1_ready"], s["p2_ready"]], "last": s["last"]}
    if user_id not in (g.player1_id, g.player2_id):
        return view
    me, foe = ("p1", "p2") if user_id == g.player1_id else ("p2", "p1")
    fired = s[f"{me}_shots"]
    enemy = s[f"{foe}_ships"]
    return {**view, "my_ships": s[f"{me}_ships"], "incoming": s[f"{foe}_shots"], "shots_fired": fired,
            "hits": [c for c in fired if any(c in ship for ship in enemy)],
            "sunk_ships": [ship for ship in enemy if set(ship) <= set(fired)]}


def public_state(g: TableGame, user_id: int | None = None) -> dict:
    if g.game_type == "battleship":
        return sea_view(g, user_id)
    if g.game_type == "hot_potato":  # explode_at клієнту не віддаємо
        return {k: g.state_json[k] for k in ("question", "exploded")}
    if g.game_type == "click_duel":  # go_at клієнту не віддаємо
        s = g.state_json
        if g.status == "finished":
            return {"phase": "finished", "reason": s["reason"], "reaction_ms": s["reaction_ms"]}
        late = time.time() - s["go_at"] if s["go_at"] else -1
        return {"phase": "go", "elapsed_ms": int(late * 1000)} if late >= 0 else {"phase": "waiting"}
    if g.game_type == "jenga_tower":
        s = g.state_json
        level = s["instability"]
        return {"turns": s["turns"], "scores": s["scores"], "fell": s["fell"],
                "stability": "стійка" if level < 35 else "хитається" if level < 60 else "на межі"}
    if g.game_type == "fast_sort" and g.status == "waiting":
        return {}
    if g.game_type == "estimate_duel":
        if g.status == "waiting":
            return {}
        question, answer = ESTIMATES[g.state_json["q"]]
        guesses = g.state_json["guesses"]
        view = {"question": question, "submitted": [str(i) in guesses for i in (0, 1)]}
        if g.status == "finished" and len(guesses) == 2:
            view.update(answer=answer, guesses=[guesses["0"], guesses["1"]])
        return view
    s = dict(g.state_json)
    s.pop("bullet", None)
    if g.status != "finished":
        s.pop("answer", None)
    if g.status == "waiting" and g.game_type == "math":
        return {}
    if "picks" in s:  # вибір суперника не віддаємо
        picks = s.pop("picks")
        s["picked"] = [str(i) in picks for i in (0, 1)]
    return s


def game_view(db: Session, g: TableGame, user_id: int | None = None) -> dict:
    names = dict(db.execute(select(TableMember.user_id, TableMember.name)
                            .where(TableMember.table_id == g.table_id)).all())
    keys = ("id", "game_type", "player1_id", "player2_id", "turn_user_id", "status", "winner_id", "version", "awarded")
    return {**{k: getattr(g, k) for k in keys}, "state": public_state(g, user_id),
            "names": [names.get(g.player1_id, "Гравець 1"), names.get(g.player2_id, "Гравець 2")]}


def find_game(db: Session, table_id: int, game_id: int, user_id: int) -> TableGame:
    membership(db, table_id, user_id)
    g = db.scalar(select(TableGame).where(TableGame.id == game_id, TableGame.table_id == table_id)
                  .with_for_update())
    if not g:
        raise HTTPException(404, "Матч не знайдено")
    explode_if_due(db, g)
    return g


def explode_if_due(db: Session, g: TableGame):
    if g.game_type != "hot_potato" or g.status != "active" or time.time() < g.state_json["explode_at"]:
        return
    winner = g.player2_id if g.turn_user_id == g.player1_id else g.player1_id
    db.execute(update(TableGame).where(TableGame.id == g.id, TableGame.version == g.version).values(
        status="finished", winner_id=winner, turn_user_id=None, version=g.version + 1,
        state_json={**g.state_json, "exploded": True}))
    db.commit()
    db.refresh(g)


def require_player(g: TableGame, user_id: int):
    if user_id not in (g.player1_id, g.player2_id):
        raise HTTPException(403, "Ви не граєте в цьому матчі")


GAMES = "/api/tables/{table_id}/games"


@app.get(GAMES)
def list_games(table_id: int, user=Depends(auth)):
    with Session(engine) as db:
        membership(db, table_id, user[0])
        rows = db.scalars(select(TableGame).where(TableGame.table_id == table_id, TableGame.status != "finished")
                          .order_by(TableGame.id.desc()).limit(20))
        return [game_view(db, g, user[0]) for g in rows]


@app.post(GAMES)
def create_game(table_id: int, body: NewGame, user=Depends(auth)):
    with Session(engine) as db:
        membership(db, table_id, user[0])
        g = TableGame(table_id=table_id, game_type=body.game_type, player1_id=user[0],
                      turn_user_id=user[0], state_json=new_state(body.game_type))
        db.add(g)
        db.commit()
        return game_view(db, g, user[0])


@app.get(GAMES + "/{game_id}")
def get_game(table_id: int, game_id: int, user=Depends(auth)):
    with Session(engine) as db:
        return game_view(db, find_game(db, table_id, game_id, user[0]), user[0])


@app.post(GAMES + "/{game_id}/join")
def join_game(table_id: int, game_id: int, user=Depends(auth)):
    with Session(engine) as db:
        find_game(db, table_id, game_id, user[0])
        done = db.execute(update(TableGame).where(
            TableGame.id == game_id, TableGame.status == "waiting", TableGame.player1_id != user[0]
        ).values(player2_id=user[0], status="active", version=TableGame.version + 1,
                 **({"state_json": started(kind)} if (kind := db.get(TableGame, game_id).game_type)
                    in ("hot_potato", "click_duel") else {})))
        if not done.rowcount:
            raise HTTPException(409, "Приєднатися вже не можна")
        db.commit()
        return game_view(db, db.get(TableGame, game_id), user[0])


def valid_fleet(ships: list[list[int]]) -> bool:
    if sorted(map(len, ships)) != [1, 1, 1, 2, 2, 3]:
        return False
    taken = {}
    for n, ship in enumerate(ships):
        cells = sorted(ship)
        if cells[0] < 0 or cells[-1] > 35:
            return False
        step = {b - a for a, b in zip(cells, cells[1:])}
        if step and not (step == {6} or (step == {1} and cells[0] // 6 == cells[-1] // 6)):
            return False
        for c in cells:
            if c in taken:
                return False
            taken[c] = n
    # різні кораблі не торкаються навіть кутами
    return all(taken[a] == taken[b] or abs(a // 6 - b // 6) > 1 or abs(a % 6 - b % 6) > 1
               for a in taken for b in taken)


def sea_move(db: Session, g: TableGame, user_id: int, body: Move):
    require_player(g, user_id)
    if g.status == "finished":
        raise HTTPException(409, "Гру вже завершено")
    me, foe = ("p1", "p2") if user_id == g.player1_id else ("p2", "p1")
    s = json.loads(json.dumps(g.state_json))
    values = {}
    if body.action == "place_ships":  # обидва розставляють одночасно, тому версію клієнта не звіряємо
        if s["phase"] != "setup" or s[f"{me}_ready"]:
            raise HTTPException(409, "Флот уже розставлено")
        if not valid_fleet(body.ships):
            raise HTTPException(422, "Некоректна розстановка")
        s[f"{me}_ships"], s[f"{me}_ready"] = body.ships, True
        if s["p1_ready"] and s["p2_ready"]:
            s["phase"], values["turn_user_id"] = "battle", g.player1_id
    elif body.action == "fire":
        if s["phase"] != "battle":
            raise HTTPException(409, "Бій ще не триває")
        if g.turn_user_id != user_id:
            raise HTTPException(403, "Зараз не ваш хід")
        if body.expected_version != g.version:
            raise HTTPException(409, "Стан гри вже змінився")
        if not (0 <= body.row < 6 and 0 <= body.col < 6):
            raise HTTPException(422, "Поза полем")
        cell, fired, enemy = body.row * 6 + body.col, s[f"{me}_shots"], s[f"{foe}_ships"]
        if cell in fired:
            raise HTTPException(409, "Сюди вже стріляли")
        fired.append(cell)
        ship = next((x for x in enemy if cell in x), None)
        result = "miss" if not ship else "sunk" if set(ship) <= set(fired) else "hit"
        s["last"] = {"by": 0 if me == "p1" else 1, "cell": cell, "result": result}
        if result == "miss":
            values["turn_user_id"] = g.player2_id if me == "p1" else g.player1_id
        if all(set(x) <= set(fired) for x in enemy):
            s["phase"] = "finished"
            values.update(status="finished", winner_id=user_id, turn_user_id=None)
    else:
        raise HTTPException(422, "Невідома дія")
    done = db.execute(update(TableGame).where(TableGame.id == g.id, TableGame.version == g.version)
                      .values(state_json=s, version=g.version + 1, **values))
    if not done.rowcount:
        raise HTTPException(409, "Стан гри вже змінився, спробуйте ще раз")
    db.commit()
    db.refresh(g)
    return game_view(db, g, user_id)


def quick_move(db: Session, g: TableGame, user_id: int, body: Move):
    require_player(g, user_id)
    if g.status == "finished" and g.game_type in ("hot_potato", "click_duel"):
        return game_view(db, g, user_id)  # вибухнуло раніше, ніж дійшов хід
    if g.status != "active":
        raise HTTPException(409, "Гра не активна")
    ids = [g.player1_id, g.player2_id]
    i = ids.index(user_id)
    s = json.loads(json.dumps(g.state_json))
    values = {}
    if g.game_type == "hot_potato" and body.action == "pass":
        if g.turn_user_id != user_id:
            raise HTTPException(403, "Бомба не у вас")
        if body.expected_version != g.version:
            raise HTTPException(409, "Стан гри вже змінився")
        s["question"] = secrets.choice([q for q in BLITZ if q != s["question"]])
        values["turn_user_id"] = ids[1 - i]
    elif g.game_type == "estimate_duel" and body.action == "submit_guess" and body.guess is not None:
        if str(i) in s["guesses"]:
            raise HTTPException(409, "Відповідь уже зафіксовано")
        s["guesses"][str(i)] = body.guess
        if len(s["guesses"]) == 2:
            answer = ESTIMATES[s["q"]][1]
            a, b = (abs(s["guesses"][k] - answer) for k in ("0", "1"))
            values.update(status="finished", turn_user_id=None,
                          winner_id=None if a == b else ids[0 if a < b else 1])
    elif g.game_type == "click_duel" and body.action == "tap":
        late = time.time() - s["go_at"]
        if late < 0:
            s["reason"] = "false_start"
            values.update(status="finished", winner_id=ids[1 - i])
        else:
            s["reaction_ms"] = int(late * 1000)
            values.update(status="finished", winner_id=user_id)
    elif g.game_type == "jenga_tower" and body.action == "pull_block" and body.block_type:
        if g.turn_user_id != user_id:
            raise HTTPException(403, "Зараз не ваш хід")
        if body.expected_version != g.version:
            raise HTTPException(409, "Стан гри вже змінився")
        low, high, points = {"safe": (8, 14, 1), "risky": (18, 28, 2), "fragile": (28, 40, 3)}[body.block_type]
        s["instability"] += low + secrets.randbelow(high - low + 1)
        s["turns"] += 1
        s["scores"][i] += points
        values["turn_user_id"] = ids[1 - i]
        if s["instability"] >= s["threshold"]:
            s["fell"] = True
            values.update(status="finished", winner_id=ids[1 - i], turn_user_id=None)
        elif s["turns"] >= 10:
            a, b = s["scores"]
            values.update(status="finished", turn_user_id=None,
                          winner_id=None if a == b else ids[0 if a > b else 1])
    elif g.game_type == "fast_sort" and body.action == "submit_sorted":
        if body.numbers != sorted(s["numbers"]):
            raise HTTPException(422, "Неправильна послідовність")
        values.update(status="finished", winner_id=user_id, turn_user_id=None)
    else:
        raise HTTPException(422, "Невідома дія")
    done = db.execute(update(TableGame).where(TableGame.id == g.id, TableGame.version == g.version)
                      .values(state_json=s, version=g.version + 1, **values))
    if not done.rowcount:
        raise HTTPException(409, "Спробуйте ще раз")
    db.commit()
    db.refresh(g)
    return game_view(db, g, user_id)


@app.post(GAMES + "/{game_id}/move")
def move(table_id: int, game_id: int, body: Move, user=Depends(auth)):
    with Session(engine) as db:
        g = find_game(db, table_id, game_id, user[0])
        if g.game_type in ("estimate_duel", "hot_potato", "click_duel", "jenga_tower", "fast_sort"):
            return quick_move(db, g, user[0], body)
        if g.game_type == "battleship":
            return sea_move(db, g, user[0], body)
        if g.game_type not in ("tictactoe", "checkers", "chess"):
            raise HTTPException(422, "Для цієї гри є /play")
        if g.turn_user_id != user[0]:
            raise HTTPException(403, "Зараз не ваш хід")
        if len(json.dumps(body.state)) > 6000 or body.state.keys() != g.state_json.keys():
            raise HTTPException(422, "Некоректний стан")
        other = g.player2_id if user[0] == g.player1_id else g.player1_id
        keep = body.keep_turn and g.game_type == "checkers"
        done = db.execute(update(TableGame).where(
            TableGame.id == game_id, TableGame.status == "active", TableGame.version == body.expected_version
        ).values(state_json=body.state, version=TableGame.version + 1,
                 status="finished" if body.finished else "active",
                 turn_user_id=None if body.finished else user[0] if keep else other,
                 winner_id=user[0] if body.finished and not body.draw else None))
        if not done.rowcount:
            raise HTTPException(409, "Стан гри вже змінився")
        db.commit()
        db.refresh(g)
        return game_view(db, g, user[0])


@app.post(GAMES + "/{game_id}/resign")
def resign(table_id: int, game_id: int, user=Depends(auth)):
    with Session(engine) as db:
        g = find_game(db, table_id, game_id, user[0])
        require_player(g, user[0])
        if g.status == "finished":
            raise HTTPException(409, "Гру вже завершено")
        g.winner_id = g.player2_id if user[0] == g.player1_id else g.player1_id  # None, якщо суперника ще нема
        g.status, g.turn_user_id, g.version = "finished", None, g.version + 1
        db.commit()
        return game_view(db, g, user[0])


@app.post(GAMES + "/{game_id}/rematch")
def rematch(table_id: int, game_id: int, user=Depends(auth)):
    with Session(engine) as db:
        g = find_game(db, table_id, game_id, user[0])
        require_player(g, user[0])
        if g.status != "finished" or not g.player2_id:
            raise HTTPException(409, "Реванш недоступний")
        if not g.rematch_id:  # обидва гравці потрапляють в один матч
            new = TableGame(table_id=table_id, game_type=g.game_type, player1_id=g.player2_id,
                            player2_id=g.player1_id, turn_user_id=g.player2_id, status="active",
                            state_json=started(g.game_type) if g.game_type in ("hot_potato", "click_duel")
                            else new_state(g.game_type))
            db.add(new)
            db.flush()
            g.rematch_id = new.id
            db.commit()
        return game_view(db, db.get(TableGame, g.rematch_id), user[0])


@app.post(GAMES + "/{game_id}/award")
def award(table_id: int, game_id: int, body: Award, user=Depends(auth)):
    with Session(engine) as db:
        membership(db, table_id, user[0], "owner", "editor")
        find_game(db, table_id, game_id, user[0])
        if not db.scalar(select(Member.id).where(Member.id == body.member_id, Member.table_id == table_id)):
            raise HTTPException(404, "Учасника не знайдено")
        done = db.execute(update(TableGame).where(
            TableGame.id == game_id, TableGame.winner_id.is_not(None), TableGame.awarded.is_(False)
        ).values(awarded=True))
        if not done.rowcount:
            raise HTTPException(409, "За цей матч +1 уже нараховано")
        db.add(Pour(member_id=body.member_id, drink_key=body.drink_key, ml=body.ml))
        db.commit()
        return {"ok": True}


class Play(BaseModel):
    choice: str = ""
    expected_version: int


@app.post(GAMES + "/{game_id}/play")
def play(table_id: int, game_id: int, body: Play, user=Depends(auth)):
    beats = {"rock": "scissors", "scissors": "paper", "paper": "rock"}
    with Session(engine) as db:
        g = find_game(db, table_id, game_id, user[0])
        require_player(g, user[0])
        if g.status != "active":
            raise HTTPException(409, "Гра не активна")
        ids = [g.player1_id, g.player2_id]
        i, loser = ids.index(user[0]), None
        s = json.loads(json.dumps(g.state_json))
        if g.game_type == "revolver":
            if g.turn_user_id != user[0]:
                raise HTTPException(403, "Зараз не ваш хід")
            if body.expected_version != g.version:
                raise HTTPException(409, "Стан гри вже змінився")
            if s["shots"] == s["bullet"]:
                loser = i
            else:
                s["shots"] += 1
                g.turn_user_id = ids[1 - i]
        elif g.game_type == "math":
            loser = 1 - i if body.choice == str(s["answer"]) else i
        elif g.game_type == "rps":
            if body.choice not in beats or str(i) in s["picks"]:
                raise HTTPException(409, "Вибір уже зроблено")
            s["picks"][str(i)] = body.choice
            if len(s["picks"]) == 2:
                a, b = s["picks"]["0"], s["picks"]["1"]
                if a != b:
                    w = 0 if beats[a] == b else 1
                    s["score"][w] += 1
                    if s["score"][w] == 3:
                        loser = 1 - w
                s["last"], s["picks"] = [a, b], {}
        else:
            raise HTTPException(422, "Невідома гра")
        if loser is not None:
            g.status, g.winner_id, g.turn_user_id = "finished", ids[1 - loser], None
        g.state_json, g.version = s, g.version + 1
        db.commit()
        return game_view(db, g, user[0])


QUESTIONS = [f"Хто з нас найчастіше {x}?" for x in (
    "каже «зараз виходжу»", "запізнюється", "губить телефон", "сидить у телефоні", "замовляє доставку",
    "співає в душі", "засинає під фільм", "забуває паролі", "фотографує їжу", "сміється з власних жартів")] + [
    "Хто найдовше збирається?", "Хто першим засне 1 січня?", "Хто з’їсть найбільше олів’є?", "Хто напише колишнім?",
    "Хто перший піде танцювати?", "Хто загубить шапку?", "Хто розплачеться від тосту?", "Хто залишиться мити посуд?",
    "Хто забуде, де поставив келих?", "Хто виконає всі обіцянки на новий рік?"]
JOBS = ["Бармен", "Лікар", "Електрик", "Блогер", "Шеф-кухар", "Вчитель", "Сантехнік", "Ді-джей"]
TRAITS = ["алергія на холод", "знає секретний рецепт олів’є", "завжди має штопор", "боїться феєрверків",
          "вміє лагодити гірлянди", "хропе", "знає 100 тостів", "носить із собою генератор"]


class Party(BaseModel):
    action: Literal["open", "new", "vote", "reveal"] = "open"
    target: int = 0


@app.post("/api/tables/{table_id}/party/{kind}")
def party(table_id: int, kind: Literal["vote", "bunker", "myth"], body: Party, user=Depends(auth)):
    uid = str(user[0])
    with Session(engine) as db:
        me = membership(db, table_id, user[0])
        g = db.scalar(select(TableGame).where(TableGame.table_id == table_id, TableGame.game_type == kind)
                      .order_by(TableGame.id.desc()).limit(1).with_for_update())
        if not g or (body.action == "new" and g.status == "finished"):
            g = TableGame(table_id=table_id, game_type=kind, player1_id=user[0], status="active",
                          state_json={"q": secrets.randbelow(len(FACTS)) if kind == "myth" else secrets.choice(QUESTIONS), "cards": {}, "votes": {},
                                      "endsAt": int(time.time()) + 120})
            db.add(g)
            db.flush()
        s = json.loads(json.dumps(g.state_json))
        if g.status == "active":
            if uid not in s["cards"]:
                s["cards"][uid] = [secrets.choice(JOBS), secrets.choice(TRAITS)]
            if body.action == "vote":
                if not (body.target in (0, 1) if kind == "myth" else db.scalar(
                        select(Member.id).where(Member.id == body.target, Member.table_id == table_id))):
                    raise HTTPException(404, "Учасника не знайдено")
                s["votes"][uid] = body.target
            tally = [list(s["votes"].values()).count(t) for t in set(s["votes"].values())]
            total = len(s["cards"]) if kind == "bunker" else db.scalar(
                select(func.count()).select_from(TableMember).where(TableMember.table_id == table_id))
            done = len(s["votes"]) >= total > 1 or (kind == "bunker" and total > 1 and max(tally, default=0) > total / 2)
            if body.action == "reveal":
                allowed = me.role in ("owner", "editor") if kind == "myth" else user[0] == g.player1_id or me.role == "owner"
                if not allowed:
                    raise HTTPException(403, "Показати результат може ведучий або власник")
                done = bool(s["votes"])
            if done:
                g.status, g.winner_id = "finished", g.player1_id  # відкриває разовий +1
            g.state_json = s
        db.commit()
        votes = list(s["votes"].values())
        if kind == "myth":
            text_, truth, why = FACTS[s["q"]]
            view = {"id": g.id, "status": g.status, "q": text_, "vote": s["votes"].get(uid), "voted": len(votes), "awarded": g.awarded}
            if g.status == "finished":
                names = dict(db.execute(select(TableMember.user_id, TableMember.name)
                                        .where(TableMember.table_id == table_id)).all())
                view.update(answer=int(truth), why=why,
                            wrong=[names.get(int(k), "?") for k, v in s["votes"].items() if v != int(truth)],
                            right=[names.get(int(k), "?") for k, v in s["votes"].items() if v == int(truth)])
            return view
        top = max((votes.count(t) for t in votes), default=0)
        return {"id": g.id, "status": g.status, "q": s["q"], "endsAt": s["endsAt"], "awarded": g.awarded,
                "cards": s["cards"].get(uid), "vote": s["votes"].get(uid), "voted": len(votes),
                "leaders": sorted({t for t in votes if votes.count(t) == top}) if g.status == "finished" else []}


class Penalty(BaseModel):
    member_ids: list[int] = Field(min_length=1, max_length=50)
    drink_key: Drink
    ml: Ml


@app.post(GAMES + "/{game_id}/penalty")
def penalty(table_id: int, game_id: int, body: Penalty, user=Depends(auth)):
    with Session(engine) as db:
        membership(db, table_id, user[0], "owner", "editor")
        find_game(db, table_id, game_id, user[0])
        ids = db.scalars(select(Member.id).where(Member.table_id == table_id, Member.id.in_(body.member_ids))).all()
        if not ids:
            raise HTTPException(404, "Учасників не знайдено")
        done = db.execute(update(TableGame).where(
            TableGame.id == game_id, TableGame.status == "finished", TableGame.game_type == "myth",
            TableGame.awarded.is_(False)).values(awarded=True))
        if not done.rowcount:
            raise HTTPException(409, "За цей раунд уже нараховано")
        db.add_all([Pour(member_id=i, drink_key=body.drink_key, ml=body.ml) for i in ids])
        db.commit()
        return {"ok": True}


@app.get(GAMES + "/{game_id}/signal")
async def signal(table_id: int, game_id: int, user=Depends(auth)):
    """Відповідає в момент сигналу: обидва дізнаються про нього одразу, а go_at лишається на сервері."""
    def read(wait: bool):
        with Session(engine) as db:
            g = find_game(db, table_id, game_id, user[0])
            if wait:
                return g.state_json["go_at"] if g.game_type == "click_duel" and g.status == "active" else None
            return game_view(db, g, user[0])

    go_at = await asyncio.to_thread(read, True)
    if go_at:
        await asyncio.sleep(max(0, go_at - time.time()) + 0.02)
    return await asyncio.to_thread(read, False)


dist = Path(__file__).parent.parent / "frontend" / "dist"
if dist.exists():
    app.mount("/", StaticFiles(directory=dist, html=True))
