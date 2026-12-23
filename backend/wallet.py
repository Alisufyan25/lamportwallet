"""
The wallet itself: accounts, payments, history and quantum vaults.
Every action that the screen animates returns a "trace": the real values
(hashes, bits, proofs, block numbers) so the steps can be shown one by one.
"""
import json
import os
import threading
import time

from eth_account import Account
from eth_utils import keccak
from web3 import Web3

import store
from chain import Chain, reason  # noqa: F401  (reason is used by app.py)
from lamport import LamportKey, message_bits, rebuild_public_key_hash
from merkle import build_tree, climb, leaf_hash, proof_for

Account.enable_unaudited_hdwallet_features()
HD_PATH = "m/44'/60'/0'/0/{}"          # the same path as MetaMask and Ganache
DEFAULT_RPC = os.environ.get("LW_RPC", "http://127.0.0.1:7545")
ZERO = b"\x00" * 32

hx = Web3.to_hex
cs = Web3.to_checksum_address
eth = lambda wei: float(Web3.from_wei(int(wei), "ether"))


def wei(amount) -> int:
    try:
        v = Web3.to_wei(str(amount).strip(), "ether")
    except Exception:
        raise ValueError("Enter an amount like 1.5")
    if v <= 0:
        raise ValueError("The amount must be more than 0.")
    return v


# ======================= network =======================
_chains = {}


def chain() -> Chain:
    # On the live website the network is fixed by the server, visitors can't change it.
    rpc = DEFAULT_RPC if store.PUBLIC else store.get_setting("rpc", DEFAULT_RPC)
    if rpc not in _chains:
        _chains[rpc] = Chain(rpc)
    return _chains[rpc]


def set_rpc(rpc: str):
    if store.PUBLIC:
        raise ValueError("The network can't be changed on the live website.")
    rpc = rpc.strip()
    st = Chain(rpc).status()
    if not st["ok"]:
        raise ValueError(f"Nothing answered at {rpc}. Is Ganache running?")
    store.set_setting("rpc", rpc)
    return st


def chain_id():
    return chain().chain_id


# ======================= setup & lock =======================
def status():
    return {
        "setup": store.has_wallet(),
        "unlocked": store.Session.unlocked(),
        "network": chain().status(),
        "selected": store.get_setting("selected"),
        "autoLock": store.get_setting("auto_lock", 15),
        "live": store.PUBLIC,
        "faucet": faucet_amount(),
    }


def _check_password(pw):
    if len(pw or "") < 8:
        raise ValueError("Use at least 8 characters for the password.")


def create_wallet(password):
    _check_password(password)
    _, phrase = Account.create_with_mnemonic()
    _start(phrase, password)
    return phrase


def restore_wallet(phrase, password):
    _check_password(password)
    phrase = " ".join(phrase.lower().split())
    try:
        Account.from_mnemonic(phrase, account_path=HD_PATH.format(0))
    except Exception:
        raise ValueError("Those words are not a valid 12-word phrase. Check the spelling and order.")
    _start(phrase, password)


def _start(phrase, password):
    store.wipe()
    store.create_secret(password, {"phrase": phrase, "imported": {}})
    _add_hd_account(0, "Account 1")
    store.set_setting("rpc", store.get_setting("rpc", DEFAULT_RPC))


def unlock(password):
    key, _ = store.open_secret(password)
    store.Session.start(key)


def lock():
    store.Session.lock()


def reveal_phrase(password):
    _, data = store.open_secret(password)
    return data["phrase"]


def export_key(address, password):
    _, data = store.open_secret(password)
    return hx(_account_from(data, address).key)


# ======================= accounts =======================
def _add_hd_account(index, name):
    data = store.read_secret()
    acct = Account.from_mnemonic(data["phrase"], account_path=HD_PATH.format(index))
    store.run("INSERT OR IGNORE INTO accounts (address, name, kind, hd_index, created_at) VALUES (?, ?, 'hd', ?, ?)",
              (acct.address, name, index, store.now()))
    if not store.get_setting("selected"):
        store.set_setting("selected", acct.address)
    return acct.address


def add_account(name=None):
    rows = store.q("SELECT hd_index FROM accounts WHERE kind = 'hd'")
    nxt = max([r["hd_index"] for r in rows], default=-1) + 1
    n = len(store.q("SELECT address FROM accounts")) + 1
    return _add_hd_account(nxt, name or f"Account {n}")


def import_account(private_key, name=None):
    try:
        acct = Account.from_key(private_key.strip())
    except Exception:
        raise ValueError("That is not a valid private key (64 hex characters).")
    data = store.read_secret()
    data["imported"][acct.address] = hx(acct.key)
    store.save_secret(store.Session.key(), data)
    n = len(store.q("SELECT address FROM accounts")) + 1
    store.run("INSERT OR IGNORE INTO accounts (address, name, kind, hd_index, created_at) VALUES (?, ?, 'imported', NULL, ?)",
              (acct.address, name or f"Imported {n}", store.now()))
    return acct.address


def rename(address, name):
    store.run("UPDATE accounts SET name = ? WHERE address = ?", ((name or "").strip()[:28] or "Account", cs(address)))


def select(address):
    if not store.q("SELECT 1 FROM accounts WHERE address = ?", (cs(address),), one=True):
        raise ValueError("Unknown account.")
    store.set_setting("selected", cs(address))


def accounts(with_balance=True):
    rows = store.q("SELECT address, name, kind FROM accounts ORDER BY rowid")
    if with_balance:
        for r in rows:
            try:
                r["balance"] = str(chain().balance(r["address"]))
            except Exception:
                r["balance"] = None
    return rows


def _account_from(data, address):
    address = cs(address)
    row = store.q("SELECT * FROM accounts WHERE address = ?", (address,), one=True)
    if not row:
        raise ValueError("This account is not in the wallet.")
    if row["kind"] == "hd":
        return Account.from_mnemonic(data["phrase"], account_path=HD_PATH.format(row["hd_index"]))
    return Account.from_key(data["imported"][address])


def signer(address=None):
    """The account that signs normal transactions and pays the network fee."""
    return _account_from(store.read_secret(), address or store.get_setting("selected"))


def names():
    out = {r["address"].lower(): r["name"] for r in store.q("SELECT address, name FROM accounts")}
    out.update({r["address"].lower(): r["name"] for r in store.q("SELECT address, name FROM vaults")})
    out.update({r["address"].lower(): r["name"] for r in store.q("SELECT address, name FROM contacts")})
    return out


# ======================= history =======================
def record(kind, tx_hash, from_addr, to_addr, amount_wei, payer=None, vault=None, key_index=None, block=None, gas_used=None, detail=None, status="done"):
    store.run("INSERT OR IGNORE INTO activity (chain_id, tx_hash, kind, from_addr, to_addr, payer, amount_wei, vault, key_index, status, block, gas_used, detail, created_at) "
              "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
              (chain_id(), tx_hash, kind, from_addr, to_addr, payer, str(amount_wei), vault, key_index, status, block, gas_used,
               json.dumps(detail) if detail is not None else None, store.now()))


def sync():
    """Look at new blocks for payments that reached our accounts from outside this app
    (for example ETH sent from Ganache or MetaMask), and save them in the history."""
    c = chain()
    try:
        latest = c.w3.eth.block_number
        if not c.local:      # a public network has far too many payments to read them all
            return
    except Exception:
        return
    key = f"scan_{c.chain_id}"
    start = store.get_setting(key)
    start = max(0, latest - 300) if start is None or start > latest else start + 1
    mine = {r["address"].lower() for r in store.q("SELECT address FROM accounts")}
    vaults = {r["address"].lower() for r in store.q("SELECT address FROM vaults WHERE chain_id = ?", (c.chain_id,))}
    known = {r["tx_hash"] for r in store.q("SELECT tx_hash FROM activity WHERE chain_id = ?", (c.chain_id,))}
    for n in range(start, latest + 1):
        block = c.w3.eth.get_block(n, full_transactions=True)
        for tx in block.transactions:
            h = hx(tx["hash"])
            to = (tx.get("to") or "").lower()
            frm = tx["from"].lower()
            if h in known:
                continue
            if to in mine or to in vaults or frm in mine:
                if to in vaults:
                    kind = "vault_deposit"
                elif not to:
                    kind = "contract"              # a new contract was created
                elif tx["value"] == 0 and len(tx.get("input") or b"") > 0:
                    kind = "contract"              # a call to a contract, only the fee was paid
                else:
                    kind = "receive" if to in mine and frm not in mine else "send"
                rcpt = c.w3.eth.get_transaction_receipt(tx["hash"])
                record(kind, h, tx["from"], tx.get("to"), tx["value"], payer=tx["from"], vault=tx.get("to") if to in vaults else None,
                       block=n, gas_used=rcpt.gasUsed, status="done" if rcpt.status == 1 else "failed")
    store.set_setting(key, latest)


def activity(address=None, vault=None, limit=40):
    cid = chain_id()
    if vault:
        rows = store.q("SELECT * FROM activity WHERE chain_id = ? AND (vault = ? OR to_addr = ?) ORDER BY id DESC LIMIT ?", (cid, cs(vault), cs(vault), limit))
    else:
        a = cs(address)
        rows = store.q("SELECT * FROM activity WHERE chain_id = ? AND (from_addr = ? OR to_addr = ? OR payer = ?) ORDER BY id DESC LIMIT ?", (cid, a, a, a, limit))
    nm = names()
    for r in rows:
        r["detail"] = json.loads(r["detail"]) if r["detail"] else None
        r["fromName"] = nm.get((r["from_addr"] or "").lower())
        r["toName"] = nm.get((r["to_addr"] or "").lower())
    return rows


# ======================= normal ETH payments =======================
def preview_send(to, amount):
    to = _address(to)
    v = wei(amount)
    me = signer()
    bal = chain().balance(me.address)
    if bal < v:
        raise ValueError("Not enough ETH for this amount.")
    fee = chain().transfer_gas(me.address, to, v) * chain().gas_price()
    return {"from": me.address, "to": to, "amount": str(v), "fee": str(fee), "total": str(v + fee), "balance": str(bal), "enough": bal >= v + fee}


def send_eth(to, amount):
    to = _address(to)
    v = wei(amount)
    me = signer()
    c = chain()
    before = {"from": c.balance(me.address), "to": c.balance(to)}
    if before["from"] < v:
        raise ValueError("Not enough ETH for this amount.")
    gas = c.transfer_gas(me.address, to, v)
    if before["from"] < v + gas * c.gas_price():
        raise ValueError("Not enough ETH for this amount plus the network fee.")
    r = c.send(me, {"to": to, "value": v, "gas": gas})
    h = hx(r.transactionHash)
    record("send", h, me.address, to, v, payer=me.address, block=r.blockNumber, gas_used=r.gasUsed)
    after = {"from": c.balance(me.address, r.blockNumber), "to": c.balance(to, r.blockNumber)}
    tx = c.w3.eth.get_transaction(r.transactionHash)
    return {"hash": h, "block": r.blockNumber, "gas": r.gasUsed, "fee": str(r.gasUsed * tx["gasPrice"]), "from": me.address, "to": to,
            "amount": str(v), "before": {k: str(x) for k, x in before.items()}, "after": {k: str(x) for k, x in after.items()},
            "signedWith": "Your normal account key (ECDSA), made from your 12 words"}


# ---------- free test ETH ----------
# Ganache: its first account gives 10 test ETH.
# Live website: a small wallet that the owner filled with Sepolia test ETH gives a little to each new visitor.
FAUCET_KEY = os.environ.get("LW_FAUCET_KEY", "").strip()
FAUCET_ETH = os.environ.get("LW_FAUCET_ETH", "0.02")
FAUCET_PER_DAY = int(os.environ.get("LW_FAUCET_PER_DAY", "20"))
_faucet_lock = threading.Lock()
_faucet_times = []


def faucet_amount():
    """How much the button gives, or None when there is no free ETH here."""
    if store.PUBLIC:
        return FAUCET_ETH if FAUCET_KEY else None
    return "10"


def faucet():
    address = cs(store.get_setting("selected"))
    if not faucet_amount():
        raise ValueError("Free test ETH is not switched on here. Copy your address and use a public Sepolia faucet.")
    v = wei(faucet_amount())
    if store.PUBLIC:
        with _faucet_lock:                                  # one at a time
            _faucet_times[:] = [t for t in _faucet_times if time.time() - t < 86400]
            if store.get_setting("got_faucet"):
                raise ValueError("This wallet already got its free test ETH.")
            if len(_faucet_times) >= FAUCET_PER_DAY:
                raise ValueError("Today's free test ETH is finished. Please try again tomorrow.")
            giver = Account.from_key(FAUCET_KEY)
            have = chain().balance(giver.address)
            if have <= v:
                raise ValueError("The free test ETH wallet is empty.")
            gas = chain().transfer_gas(giver.address, address, v)
            if have < v + gas * chain().gas_price():
                raise ValueError("The free test ETH wallet is empty.")
            r = chain().send(giver, {"to": address, "value": v, "gas": gas})
            _faucet_times.append(time.time())
            store.set_setting("got_faucet", True)
            giver = giver.address
    else:
        r, giver = chain().faucet(address, v)
    record("faucet", hx(r.transactionHash), giver, address, v, payer=giver, block=r.blockNumber, gas_used=r.gasUsed)
    return {"hash": hx(r.transactionHash), "block": r.blockNumber, "from": giver, "amount": faucet_amount()}


def _address(a):
    a = (a or "").strip()
    if not Web3.is_address(a):
        raise ValueError("Enter a full address that starts with 0x (42 characters).")
    return cs(a)


# ======================= quantum vaults =======================
_tree_cache = {}


def _tree(row):
    """Rebuild a key tree from its (decrypted) seed. Cached in memory."""
    # the seed's root is part of the key: on the live website many visitors have a row with id 1
    ck = (store.visitor.get(), row["id"], row["root"])
    if ck not in _tree_cache:
        seed = store.open_seed(row)
        key_hashes, levels = build_tree(seed, row["depth"])
        if len(_tree_cache) > 300:
            _tree_cache.clear()
        _tree_cache[ck] = (seed, key_hashes, levels)
    return _tree_cache[ck]


def _new_tree(vault, depth, tree_no, status):
    seed = os.urandom(32)
    key_hashes, levels = build_tree(seed, depth)
    nonce, ct = store.seal_seed(seed)
    tid = store.run("INSERT INTO key_trees (vault, chain_id, tree_no, depth, root, seed_nonce, seed_ct, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (vault, chain_id(), tree_no, depth, hx(levels[-1][0]), nonce, ct, status, store.now()))
    return tid, key_hashes, levels


def _active_tree(vault):
    row = store.q("SELECT * FROM key_trees WHERE vault = ? AND chain_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1", (cs(vault), chain_id()), one=True)
    if not row:
        raise ValueError("The keys for this vault are not in this wallet.")
    return row


def _short_levels(levels):
    return [[hx(n) for n in level] for level in levels]


def create_vault(name, depth, deposit):
    depth = int(depth)
    if depth not in (2, 3, 4, 5):
        raise ValueError("Choose 4, 8, 16 or 32 keys.")
    dep = wei(deposit) if str(deposit).strip() not in ("", "0") else 0
    me = signer()
    c = chain()
    if c.balance(me.address) < dep:
        raise ValueError("Your account does not have that much ETH.")
    t0 = time.time()
    seed = os.urandom(32)
    key_hashes, levels = build_tree(seed, depth)
    made_in = time.time() - t0
    root = levels[-1][0]
    r = c.deploy_vault(me, root, depth, dep)
    address = r.contractAddress
    store.run("INSERT OR REPLACE INTO vaults (address, chain_id, name, depth, owner, created_block, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
              (address, c.chain_id, (name or "").strip()[:28] or "Quantum vault", depth, me.address, r.blockNumber, store.now()))
    nonce, ct = store.seal_seed(seed)
    tid = store.run("INSERT INTO key_trees (vault, chain_id, tree_no, depth, root, seed_nonce, seed_ct, status, created_at) VALUES (?, ?, 1, ?, ?, ?, ?, 'active', ?)",
                    (address, c.chain_id, depth, hx(root), nonce, ct, store.now()))
    h = hx(r.transactionHash)
    record("vault_create", h, me.address, address, dep, payer=me.address, vault=address, block=r.blockNumber, gas_used=r.gasUsed)
    sample = LamportKey(seed, 0)
    return {
        "address": address, "name": name, "depth": depth, "keys": 2 ** depth, "deposit": str(dep),
        "secretsPerKey": 512, "seconds": round(made_in, 2),
        "sampleKey": {"secret0": hx(sample.secrets[0][0]), "secret1": hx(sample.secrets[0][1]),
                      "public0": hx(sample.public[0][0]), "public1": hx(sample.public[0][1]), "fingerprint": hx(key_hashes[0])},
        "keyHashes": [hx(k) for k in key_hashes], "levels": _short_levels(levels), "root": hx(root),
        "tx": {"hash": h, "block": r.blockNumber, "gas": r.gasUsed},
        "onChainRoot": hx(c.vault_state(address, r.blockNumber)["root"]),
    }


def vaults():
    c = chain()
    out = []
    for v in store.q("SELECT * FROM vaults WHERE chain_id = ? ORDER BY created_block DESC", (c.chain_id,)):
        try:
            st = c.vault_state(v["address"])
            v.update(balance=str(st["balance"]), keyIndex=st["keyIndex"], total=2 ** st["depth"], left=2 ** st["depth"] - st["keyIndex"], payments=st["nonce"], found=True)
        except Exception:
            v.update(found=False)
        out.append(v)
    return out


def vault_detail(address):
    address = cs(address)
    c = chain()
    v = store.q("SELECT * FROM vaults WHERE address = ? AND chain_id = ?", (address, c.chain_id), one=True)
    if not v:
        raise ValueError("This vault is not in your wallet on this network.")
    try:
        st = c.vault_state(address)
    except Exception:
        raise ValueError("This vault is not on the blockchain any more. Was Ganache restarted?")
    row = _active_tree(address)
    _, key_hashes, levels = _tree(row)
    trees = store.q("SELECT tree_no, root, status, created_at FROM key_trees WHERE vault = ? AND chain_id = ? ORDER BY id", (address, c.chain_id))
    return {
        **v, "balance": str(st["balance"]), "root": hx(st["root"]), "depth": st["depth"], "keyIndex": st["keyIndex"],
        "payments": st["nonce"], "total": 2 ** st["depth"], "left": 2 ** st["depth"] - st["keyIndex"],
        "treeNo": row["tree_no"], "rootMatches": hx(st["root"]) == row["root"],
        "levels": _short_levels(levels), "keyHashes": [hx(k) for k in key_hashes], "trees": trees,
        "activity": activity(vault=address),
    }


def vault_deposit(address, amount):
    address = cs(address)
    v = wei(amount)
    me = signer()
    r = chain().send(me, {"to": address, "value": v})
    record("vault_deposit", hx(r.transactionHash), me.address, address, v, payer=me.address, vault=address, block=r.blockNumber, gas_used=r.gasUsed)
    return {"hash": hx(r.transactionHash), "block": r.blockNumber}


def message_hash(vault, cid, nonce, to, amount, new_root):
    """The exact message the contract rebuilds (abi.encodePacked)."""
    packed = (bytes.fromhex(vault[2:]) + cid.to_bytes(32, "big") + nonce.to_bytes(32, "big") +
              bytes.fromhex(to[2:]) + amount.to_bytes(32, "big") + new_root)
    return packed, keccak(packed)


def _signature(address, to, amount_wei, key_index=None, seed=None, levels=None, st=None, new_root=ZERO):
    """Make a complete Lamport signature + Merkle proof for a payment."""
    c = chain()
    st = st or c.vault_state(address)
    if seed is None:
        seed, _, levels = _tree(_active_tree(address))
    k = st["keyIndex"] if key_index is None else key_index
    packed, h = message_hash(address, c.chain_id, st["nonce"], to, amount_wei, new_root)
    key = LamportKey(seed, k)
    sig, other = key.sign(h)
    proof = proof_for(levels, k)
    return {"packed": packed, "hash": h, "key": key, "k": k, "sig": sig, "other": other, "proof": proof, "levels": levels, "newRoot": new_root}


def vault_send(address, to, amount):
    address, to = cs(address), _address(to)
    v = wei(amount)
    c = chain()
    me = signer()
    st = c.vault_state(address)
    if st["balance"] < v:
        raise ValueError(f"The vault has only {eth(st['balance']):g} ETH.")
    row = _active_tree(address)
    seed, key_hashes, levels = _tree(row)
    if hx(levels[-1][0]) != hx(st["root"]):
        raise ValueError("The keys in this wallet do not match the vault's root.")
    total = 2 ** st["depth"]
    k = st["keyIndex"]
    last = k == total - 1
    new_tid, new_root, new_levels = None, ZERO, None
    if last:     # last key: make a fresh tree now, and its root goes into this signed payment
        new_tid, _, new_levels = _new_tree(address, st["depth"], row["tree_no"] + 1, "pending")
        new_root = new_levels[-1][0]

    s = _signature(address, to, v, seed=seed, levels=levels, st=st, new_root=new_root)
    # check what the contract will check, in Python, before sending
    rebuilt = rebuild_public_key_hash(s["hash"], s["sig"], s["other"])
    leaf = leaf_hash(k, rebuilt)
    top, steps = climb(leaf, k, s["proof"])
    fn = c.vault(address).functions.sendWithSignature(to, v, new_root, s["sig"], s["other"], s["proof"])
    before = {"vault": c.balance(address), "to": c.balance(to), "payer": c.balance(me.address)}
    try:
        r = c.send(me, c.call_tx(me, fn))
    except Exception:
        if new_tid:
            store.run("DELETE FROM key_trees WHERE id = ?", (new_tid,))
        raise
    if new_tid:
        store.run("UPDATE key_trees SET status = 'used' WHERE id = ?", (row["id"],))
        store.run("UPDATE key_trees SET status = 'active' WHERE id = ?", (new_tid,))
    h = hx(r.transactionHash)
    detail = {"sig": [hx(x) for x in s["sig"]], "other": [hx(x) for x in s["other"]], "proof": [hx(x) for x in s["proof"]],
              "newRoot": hx(new_root), "nonce": st["nonce"], "amount": str(v), "to": to}
    record("vault_send", h, address, to, v, payer=me.address, vault=address, key_index=k, block=r.blockNumber, gas_used=r.gasUsed, detail=detail)
    after = {"vault": c.balance(address, r.blockNumber), "to": c.balance(to, r.blockNumber), "payer": c.balance(me.address, r.blockNumber)}
    st2 = c.vault_state(address, r.blockNumber)
    bits = message_bits(s["hash"])
    return {
        "vault": address, "to": to, "amount": str(v), "payer": me.address, "toName": names().get(to.lower()),
        "message": {"vault": address, "chainId": c.chain_id, "nonce": st["nonce"], "to": to, "amount": str(v), "newRoot": hx(new_root)},
        "packed": hx(s["packed"]), "hash": hx(s["hash"]), "bits": "".join(map(str, bits)),
        "keyIndex": k, "total": total, "lastKey": last,
        "revealed": [{"i": i, "bit": bits[i], "secret": hx(s["sig"][i]), "hidden": hx(s["other"][i])} for i in range(6)],
        "publicKeyHash": hx(s["key"].public_key_hash()), "rebuiltKeyHash": hx(rebuilt),
        "leaf": hx(leaf), "steps": [{**x, "sibling": hx(x["sibling"]), "node": hx(x["node"])} for x in steps],
        "computedRoot": hx(top), "chainRoot": hx(st["root"]), "levels": _short_levels(levels),
        "checks": [
            {"name": "Signature rebuilt the key fingerprint", "ok": rebuilt == key_hashes[k]},
            {"name": f"Key #{k} is a leaf of the tree", "ok": True},
            {"name": "The climb reached the saved root", "ok": top == st["root"]},
            {"name": "The vault has enough ETH", "ok": before["vault"] >= v},
        ],
        "tx": {"hash": h, "block": r.blockNumber, "gas": r.gasUsed},
        "before": {x: str(y) for x, y in before.items()}, "after": {x: str(y) for x, y in after.items()},
        "switched": last, "newTree": _short_levels(new_levels) if new_levels else None,
        "keyIndexAfter": st2["keyIndex"], "leftAfter": 2 ** st2["depth"] - st2["keyIndex"],
        "sizes": {"signatureKB": round(256 * 32 * 2 / 1024, 1), "proofHashes": len(s["proof"])},
    }


def vault_proof(address, index):
    address = cs(address)
    row = _active_tree(address)
    _, key_hashes, levels = _tree(row)
    index = int(index)
    if not 0 <= index < len(key_hashes):
        raise ValueError("No key with that number.")
    st = chain().vault_state(address)
    leaf = leaf_hash(index, key_hashes[index])
    top, steps = climb(leaf, index, proof_for(levels, index))
    return {"index": index, "keyHash": hx(key_hashes[index]), "leaf": hx(leaf), "steps": [{**x, "sibling": hx(x["sibling"]), "node": hx(x["node"])} for x in steps],
            "computedRoot": hx(top), "chainRoot": hx(st["root"]), "match": top == st["root"],
            "status": "used" if index < st["keyIndex"] else ("next" if index == st["keyIndex"] else "unused")}


def vault_attacks(address):
    """Six ways a thief might try to take the money. Each is a DRY RUN:
    we ask the blockchain 'would you accept this?' and nothing is sent."""
    address = cs(address)
    c = chain()
    me = signer()
    st = c.vault_state(address)
    contract = c.vault(address).functions
    thief = cs("0x" + keccak(b"thief")[-20:].hex())
    small = min(Web3.to_wei("0.1", "ether"), max(st["balance"], 1))
    results = []

    def attempt(key, title, changed, sig, to, amount, new_root=ZERO):
        fn = contract.sendWithSignature(to, amount, new_root, sig["sig"], sig["other"], sig["proof"])
        ok, why = c.dry_run(me, fn)
        results.append({"id": key, "title": title, "changed": changed, "accepted": ok, "reason": why, "keyIndex": sig["k"],
                        "to": to, "amount": str(amount)})

    last_key = st["keyIndex"] == 2 ** st["depth"] - 1
    # 0. honest payment (shows that a correct one IS accepted)
    if not last_key and st["balance"] >= small:
        good = _signature(address, me.address, small, st=st)
        attempt("honest", "Honest payment (for comparison)", "Nothing. A correct signature, proof and amount.", good, me.address, small)
    # 1. replay an old payment
    old = store.q("SELECT detail, tx_hash FROM activity WHERE vault = ? AND chain_id = ? AND kind = 'vault_send' ORDER BY id DESC LIMIT 1", (address, c.chain_id), one=True)
    if old:
        d = json.loads(old["detail"])
        sig = {"sig": d["sig"], "other": d["other"], "proof": d["proof"], "k": None}
        attempt("replay", "Copy an old payment and send it again", f"Reused the exact signature from {old['tx_hash'][:10]}…", sig, cs(d["to"]), int(d["amount"]), bytes.fromhex(d["newRoot"][2:]))
    else:
        results.append({"id": "replay", "title": "Copy an old payment and send it again", "skipped": "Make one payment from this vault first."})
    if not last_key:
        good = _signature(address, me.address, small, st=st)
        # 2. change the amount
        attempt("amount", "Change the amount after signing", "Signed for a small amount, then asked for 10 times more.", good, me.address, small * 10)
        # 3. change who gets paid
        attempt("receiver", "Send the money to the thief instead", "Kept the signature, changed the receiver to the thief.", good, thief, small)
        # 4. made-up key
        fake_seed = os.urandom(32)
        fk = LamportKey(fake_seed, st["keyIndex"])
        _, h = message_hash(address, c.chain_id, st["nonce"], thief, small, ZERO)
        fs, fo = fk.sign(h)
        real_levels = _tree(_active_tree(address))[2]
        attempt("fake", "Sign with a made-up key", "A new Lamport key that is not in the vault's tree.",
                {"sig": fs, "other": fo, "proof": proof_for(real_levels, st["keyIndex"]), "k": st["keyIndex"]}, thief, small)
        # 5. reuse an old key
        if st["keyIndex"] > 0:
            used = _signature(address, thief, small, key_index=st["keyIndex"] - 1, st=st)
            attempt("used", "Use a key that was already used", f"Signed a new payment with key #{st['keyIndex'] - 1}, which is used up.", used, thief, small)
        else:
            results.append({"id": "used", "title": "Use a key that was already used", "skipped": "No key is used yet. Make one payment first."})
        # 6. more than the vault has
        big = st["balance"] + Web3.to_wei(1, "ether")
        rich = _signature(address, me.address, big, st=st)
        attempt("balance", "Take more than the vault holds", "A correct signature, but for more ETH than the vault has.", rich, me.address, big)
    for r in results:
        if r.get("skipped"):
            continue
        r["blocked"] = not r["accepted"]
        r["expected"] = r["id"] == "honest"
    return {"vault": address, "keyIndex": st["keyIndex"], "nonce": st["nonce"], "thief": thief, "results": results}


# ======================= database viewer =======================
def records():
    """What is inside the SQLite file, for the Records page. Secrets stay hidden."""
    tables = {}
    tables["accounts"] = store.q("SELECT address, name, kind, hd_index, created_at FROM accounts")
    tables["vaults"] = store.q("SELECT address, chain_id, name, depth, owner, created_block, created_at FROM vaults")
    tables["key_trees"] = store.q("SELECT id, vault, chain_id, tree_no, depth, root, length(seed_ct) AS seed_bytes, status, created_at FROM key_trees")
    for r in tables["key_trees"]:
        r["seed"] = f"encrypted ({r.pop('seed_bytes')} bytes)"
    tables["activity"] = store.q("SELECT id, chain_id, kind, tx_hash, from_addr, to_addr, amount_wei, key_index, block, gas_used, status, created_at FROM activity ORDER BY id DESC LIMIT 200")
    sec = store.q("SELECT length(ciphertext) AS size, created_at FROM secret", one=True)
    tables["secret"] = [{"what": "12 words + imported keys", "stored_as": f"AES-256-GCM encrypted ({sec['size']} bytes)" if sec else "-", "created_at": sec and sec["created_at"]}]
    tables["settings"] = store.q("SELECT key, value FROM settings")
    tables["contacts"] = store.q("SELECT address, name FROM contacts")
    path = store.db_path()
    return {"file": "your own database file on the server" if store.PUBLIC else "data/lamportwallet.db", "size": os.path.getsize(path), "tables": tables}


def add_contact(address, name):
    store.run("INSERT OR REPLACE INTO contacts (address, name) VALUES (?, ?)", (_address(address), (name or "").strip()[:28] or "Contact"))


def contacts():
    return store.q("SELECT address, name FROM contacts ORDER BY name")
