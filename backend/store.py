"""
SQLite database + encryption.

What is saved here (file: data/lamportwallet.db):
  settings   network address, selected account, last scanned block
  secret     your 12 words and imported keys, ENCRYPTED with your password
  accounts   account names and addresses (public information)
  vaults     your quantum vault contracts
  key_trees  one row per Lamport key tree: its root + its seed (seed ENCRYPTED)
  activity   history of payments (hash, amount, block, gas ...)
  contacts   saved addresses with names

What is NOT saved here: balances. Balances live on the blockchain (Ganache).
The app asks the blockchain for them every time.

Encryption: your password -> PBKDF2-SHA256 (200,000 rounds) -> 256-bit key -> AES-GCM.
The password itself is never saved.
"""
import base64
import contextvars
import json
import os
import sqlite3
import threading
import time

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

DATA_DIR = os.environ.get("LW_DATA", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data"))
PUBLIC = os.environ.get("LW_PUBLIC") == "1"     # True on the live website, False on your own computer

# On the live website every visitor has a separate wallet, so every visitor has a separate
# database file. The visitor's random id comes from a cookie (see app.py).
visitor = contextvars.ContextVar("visitor", default="local")


def db_path():
    if PUBLIC:
        return os.path.join(DATA_DIR, "visitors", visitor.get() + ".db")
    return os.path.join(DATA_DIR, "lamportwallet.db")

ROUNDS = 200_000

SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS secret (id INTEGER PRIMARY KEY CHECK (id = 1), salt BLOB, nonce BLOB, ciphertext BLOB, created_at TEXT);
CREATE TABLE IF NOT EXISTS accounts (address TEXT PRIMARY KEY, name TEXT, kind TEXT, hd_index INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS vaults (address TEXT, chain_id INTEGER, name TEXT, depth INTEGER, owner TEXT, created_block INTEGER, created_at TEXT, PRIMARY KEY (address, chain_id));
CREATE TABLE IF NOT EXISTS key_trees (id INTEGER PRIMARY KEY AUTOINCREMENT, vault TEXT, chain_id INTEGER, tree_no INTEGER, depth INTEGER, root TEXT, seed_nonce BLOB, seed_ct BLOB, status TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY AUTOINCREMENT, chain_id INTEGER, tx_hash TEXT, kind TEXT, from_addr TEXT, to_addr TEXT, payer TEXT, amount_wei TEXT, vault TEXT, key_index INTEGER, status TEXT, block INTEGER, gas_used INTEGER, detail TEXT, created_at TEXT, UNIQUE (chain_id, tx_hash, kind));
CREATE TABLE IF NOT EXISTS contacts (address TEXT PRIMARY KEY, name TEXT);
"""

_lock = threading.RLock()


def now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def db():
    path = db_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    con = sqlite3.connect(path, check_same_thread=False)
    con.row_factory = sqlite3.Row
    return con


def init():
    with _lock, db() as con:
        con.executescript(SCHEMA)


def q(sql, args=(), one=False):
    with _lock, db() as con:
        rows = con.execute(sql, args).fetchall()
    rows = [dict(r) for r in rows]
    return (rows[0] if rows else None) if one else rows


def run(sql, args=()):
    with _lock, db() as con:
        cur = con.execute(sql, args)
        return cur.lastrowid


def get_setting(key, default=None):
    row = q("SELECT value FROM settings WHERE key = ?", (key,), one=True)
    return json.loads(row["value"]) if row else default


def set_setting(key, value):
    run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, json.dumps(value)))


# ---------------- encryption ----------------
class Session:
    """Keeps the AES key in memory while a wallet is unlocked (one entry per visitor)."""
    _open = {}      # visitor id -> [key, time of last use]

    @classmethod
    def start(cls, key):
        cls._open[visitor.get()] = [key, time.time()]

    @classmethod
    def key(cls):
        entry = cls._open.get(visitor.get())
        return entry[0] if entry else None

    @classmethod
    def unlocked(cls):
        entry = cls._open.get(visitor.get())
        if not entry:
            return False
        minutes = get_setting("auto_lock", 15)
        if minutes and time.time() - entry[1] > minutes * 60:
            cls.lock()
            return False
        entry[1] = time.time()
        return True

    @classmethod
    def lock(cls):
        cls._open.pop(visitor.get(), None)


def derive_key(password: str, salt: bytes) -> bytes:
    kdf = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ROUNDS)
    return kdf.derive(password.encode())


def encrypt(key: bytes, data: bytes):
    nonce = os.urandom(12)
    return nonce, AESGCM(key).encrypt(nonce, data, None)


def decrypt(key: bytes, nonce: bytes, ct: bytes) -> bytes:
    return AESGCM(key).decrypt(nonce, ct, None)


def has_wallet():
    return q("SELECT id FROM secret WHERE id = 1", one=True) is not None


def save_secret(key: bytes, data: dict, salt: bytes = None):
    if salt is None:
        salt = q("SELECT salt FROM secret WHERE id = 1", one=True)["salt"]
    nonce, ct = encrypt(key, json.dumps(data).encode())
    run("INSERT INTO secret (id, salt, nonce, ciphertext, created_at) VALUES (1, ?, ?, ?, ?) "
        "ON CONFLICT(id) DO UPDATE SET nonce = excluded.nonce, ciphertext = excluded.ciphertext", (salt, nonce, ct, now()))


def create_secret(password: str, data: dict):
    salt = os.urandom(16)
    key = derive_key(password, salt)
    save_secret(key, data, salt)
    Session.start(key)


def open_secret(password: str) -> dict:
    """Checks the password by decrypting. Raises ValueError if it is wrong."""
    row = q("SELECT * FROM secret WHERE id = 1", one=True)
    key = derive_key(password, row["salt"])
    try:
        data = json.loads(decrypt(key, row["nonce"], row["ciphertext"]))
    except Exception:
        raise ValueError("Wrong password.")
    return key, data


def read_secret() -> dict:
    if not Session.unlocked():
        raise PermissionError("The wallet is locked.")
    row = q("SELECT * FROM secret WHERE id = 1", one=True)
    return json.loads(decrypt(Session.key(), row["nonce"], row["ciphertext"]))


def seal_seed(seed: bytes):
    if not Session.unlocked():
        raise PermissionError("The wallet is locked.")
    return encrypt(Session.key(), seed)


def open_seed(row) -> bytes:
    if not Session.unlocked():
        raise PermissionError("The wallet is locked.")
    return decrypt(Session.key(), row["seed_nonce"], row["seed_ct"])


def wipe():
    with _lock:
        if os.path.exists(db_path()):
            os.remove(db_path())
    Session.lock()
    init()


# ---------------- browser backup (live website only) ----------------
# A free web host deletes its files when it restarts. So the page keeps a copy of the
# visitor's database in the visitor's own browser. The 12 words and the key seeds in the
# copy are still encrypted with the password.
BACKUP = {
    "settings": ["key", "value"],
    "secret": ["id", "salt", "nonce", "ciphertext", "created_at"],
    "accounts": ["address", "name", "kind", "hd_index", "created_at"],
    "vaults": ["address", "chain_id", "name", "depth", "owner", "created_block", "created_at"],
    "key_trees": ["id", "vault", "chain_id", "tree_no", "depth", "root", "seed_nonce", "seed_ct", "status", "created_at"],
    "activity": ["id", "chain_id", "tx_hash", "kind", "from_addr", "to_addr", "payer", "amount_wei", "vault", "key_index",
                 "status", "block", "gas_used", "detail", "created_at"],
    "contacts": ["address", "name"],
}


def export_backup():
    out = {}
    for table, cols in BACKUP.items():
        rows = q(f"SELECT {', '.join(cols)} FROM {table}")
        for r in rows:
            for c, v in r.items():
                if isinstance(v, bytes):
                    r[c] = {"b64": base64.b64encode(v).decode()}
        out[table] = rows
    # a Lamport signature is 32 KB of text: keep only the newest one of each vault (for the replay test)
    seen = set()
    for r in reversed(out["activity"]):
        if r["detail"]:
            if r["vault"] in seen:
                r["detail"] = None
            seen.add(r["vault"])
    return out


def import_backup(data):
    if has_wallet():
        raise ValueError("There is already a wallet here.")
    if not isinstance(data, dict) or not data.get("secret"):
        raise ValueError("This backup is not complete.")
    with _lock, db() as con:
        for table, cols in BACKUP.items():
            for r in data.get(table, [])[:2000]:
                vals = [base64.b64decode(r[c]["b64"]) if isinstance(r.get(c), dict) else r.get(c) for c in cols]
                con.execute(f"INSERT OR REPLACE INTO {table} ({', '.join(cols)}) VALUES ({', '.join('?' * len(cols))})", vals)
