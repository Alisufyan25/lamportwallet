"""
LamportWallet - Python backend (Flask).

Run:   python backend/app.py      then open http://127.0.0.1:5000
It serves the web page (folder web/) and a small JSON API that the page calls.
All keys, signing and the Lamport/Merkle math happen here in Python.
"""
import os
import re
import secrets
import traceback

from flask import Flask, g, jsonify, request, send_from_directory

import store
import wallet

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")
app = Flask(__name__, static_folder=None)
app.json.sort_keys = False   # keep table columns in their real order
app.config["MAX_CONTENT_LENGTH"] = 4 * 1024 * 1024
if not store.PUBLIC:
    store.init()

# Actions that change something or need the keys must come from our own page.
# The page sends the header X-LW: 1; another website cannot add it without our permission (CORS).
OPEN = {"status", "setup_create", "setup_restore", "unlock", "network_get", "backup_put"}


@app.before_request
def who():
    """Live website: give every visitor a random id in a cookie. It chooses their own database file."""
    if store.PUBLIC and request.path.startswith("/api/"):
        vid = request.cookies.get("lw_visitor", "")
        if not re.fullmatch(r"[0-9a-f]{48}", vid):
            vid = g.new_visitor = secrets.token_hex(24)
        store.visitor.set(vid)
        store.init()


@app.before_request
def guard():
    if request.path.startswith("/api/") and request.method != "GET" and request.headers.get("X-LW") != "1":
        return jsonify(error="Blocked: requests must come from the LamportWallet page."), 403
    ep = request.endpoint or ""
    if request.path.startswith("/api/") and ep not in OPEN and not store.Session.unlocked():
        return jsonify(error="The wallet is locked.", locked=True), 401


@app.errorhandler(Exception)
def failed(e):
    if isinstance(e, (ValueError, PermissionError)):
        return jsonify(error=str(e), locked=isinstance(e, PermissionError)), 400 if isinstance(e, ValueError) else 401
    traceback.print_exc()
    return jsonify(error=wallet.reason(e) if hasattr(wallet, "reason") else str(e)), 500


def body():
    return request.get_json(silent=True) or {}


# ---------- page ----------
@app.get("/")
def index():
    return send_from_directory(WEB, "index.html")


@app.get("/<path:path>")
def files(path):
    if path.startswith("api/"):
        return jsonify(error="Not found"), 404
    return send_from_directory(WEB, path)


@app.after_request
def no_cache(resp):
    if g.get("new_visitor"):
        resp.set_cookie("lw_visitor", g.new_visitor, max_age=90 * 86400, httponly=True, samesite="Lax", secure=os.environ.get("LW_INSECURE_COOKIE") != "1")
    resp.headers["Cache-Control"] = "no-store"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    return resp


# ---------- setup and lock ----------
@app.get("/api/status", endpoint="status")
def api_status():
    return jsonify(wallet.status())


@app.post("/api/setup/create", endpoint="setup_create")
def api_create():
    return jsonify(phrase=wallet.create_wallet(body().get("password")))


@app.post("/api/setup/restore", endpoint="setup_restore")
def api_restore():
    b = body()
    wallet.restore_wallet(b.get("phrase", ""), b.get("password"))
    return jsonify(ok=True)


@app.post("/api/unlock", endpoint="unlock")
def api_unlock():
    wallet.unlock(body().get("password", ""))
    return jsonify(ok=True)


@app.post("/api/lock")
def api_lock():
    wallet.lock()
    return jsonify(ok=True)


@app.post("/api/reveal")
def api_reveal():
    return jsonify(phrase=wallet.reveal_phrase(body().get("password", "")))


@app.post("/api/export-key")
def api_export():
    b = body()
    return jsonify(key=wallet.export_key(b.get("address"), b.get("password", "")))


@app.get("/api/network", endpoint="network_get")
def api_network():
    return jsonify(wallet.chain().status())


@app.post("/api/network")
def api_network_set():
    return jsonify(wallet.set_rpc(body().get("rpc", "")))


@app.post("/api/auto-lock")
def api_autolock():
    store.set_setting("auto_lock", int(body().get("minutes", 15)))
    return jsonify(ok=True)


@app.post("/api/reset")
def api_reset():
    if body().get("confirm") != "REMOVE":
        raise ValueError("Type REMOVE to confirm.")
    store.wipe()
    return jsonify(ok=True)


# ---------- accounts and payments ----------
@app.get("/api/accounts")
def api_accounts():
    return jsonify(accounts=wallet.accounts(), selected=store.get_setting("selected"))


@app.post("/api/accounts")
def api_add_account():
    return jsonify(address=wallet.add_account(body().get("name")))


@app.post("/api/accounts/import")
def api_import():
    b = body()
    return jsonify(address=wallet.import_account(b.get("privateKey", ""), b.get("name")))


@app.post("/api/accounts/select")
def api_select():
    wallet.select(body().get("address"))
    return jsonify(ok=True)


@app.post("/api/accounts/rename")
def api_rename():
    b = body()
    wallet.rename(b.get("address"), b.get("name"))
    return jsonify(ok=True)


@app.get("/api/home")
def api_home():
    wallet.sync()
    sel = store.get_setting("selected")
    return jsonify(address=sel, balance=str(wallet.chain().balance(sel)), activity=wallet.activity(sel), network=wallet.chain().status())


@app.post("/api/send/preview")
def api_send_preview():
    b = body()
    return jsonify(wallet.preview_send(b.get("to"), b.get("amount")))


@app.post("/api/send")
def api_send():
    b = body()
    return jsonify(wallet.send_eth(b.get("to"), b.get("amount")))


@app.post("/api/faucet")
def api_faucet():
    return jsonify(wallet.faucet())


@app.get("/api/contacts")
def api_contacts():
    return jsonify(contacts=wallet.contacts())


@app.post("/api/contacts")
def api_add_contact():
    b = body()
    wallet.add_contact(b.get("address"), b.get("name"))
    return jsonify(ok=True)


# ---------- quantum vaults ----------
@app.get("/api/vaults")
def api_vaults():
    return jsonify(vaults=wallet.vaults())


@app.post("/api/vaults")
def api_create_vault():
    b = body()
    return jsonify(wallet.create_vault(b.get("name"), b.get("depth", 3), b.get("deposit", "0")))


@app.get("/api/vaults/<address>")
def api_vault(address):
    return jsonify(wallet.vault_detail(address))


@app.post("/api/vaults/<address>/deposit")
def api_vault_deposit(address):
    return jsonify(wallet.vault_deposit(address, body().get("amount")))


@app.post("/api/vaults/<address>/send")
def api_vault_send(address):
    b = body()
    return jsonify(wallet.vault_send(address, b.get("to"), b.get("amount")))


@app.get("/api/vaults/<address>/proof/<int:index>")
def api_vault_proof(address, index):
    return jsonify(wallet.vault_proof(address, index))


@app.post("/api/vaults/<address>/attacks")
def api_vault_attacks(address):
    return jsonify(wallet.vault_attacks(address))


# ---------- browser backup (live website only) ----------
@app.get("/api/backup")
def api_backup():
    return jsonify(store.export_backup() if store.PUBLIC else {})


@app.post("/api/backup", endpoint="backup_put")
def api_backup_put():
    if not store.PUBLIC:
        raise ValueError("Only used on the live website.")
    store.import_backup(body())
    return jsonify(ok=True)


# ---------- database ----------
@app.get("/api/records")
def api_records():
    return jsonify(wallet.records())


if __name__ == "__main__":
    port = int(os.environ.get("LW_PORT", 5000))
    print(f"\n  LamportWallet is running:  http://127.0.0.1:{port}\n  Blockchain (RPC): {wallet.chain().rpc}\n  Database: {store.db_path()}\n")
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
