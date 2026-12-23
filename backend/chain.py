"""
Talking to the blockchain with web3.py: Ganache on your computer, Sepolia on the live website.
The blockchain is where balances and the vault contracts really live.
"""
import json
import os
import re
import time

from web3 import Web3
from web3.exceptions import ContractLogicError

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, "contracts", "MerkleLamportWallet.json")) as f:
    VAULT = json.load(f)

NAMES = {1337: "Ganache", 5777: "Ganache", 31337: "Hardhat", 11155111: "Sepolia"}
LOCAL = {1337, 5777, 31337}                                  # test chains on your own computer
EXPLORER = {11155111: "https://sepolia.etherscan.io"}      # public site that shows every transaction


def reason(err) -> str:
    """Turn a blockchain error into a short sentence."""
    text = str(err.args[0] if getattr(err, "args", None) else err)
    if isinstance(err, ContractLogicError) and getattr(err, "message", None):
        text = err.message
    # Ganache and Hardhat hide the contract's message inside a long text: take only the message
    found = re.search(r"revert(?:ed)?(?: with reason string)? ['\"]?([a-z][a-z0-9 :,]{2,60})", text)
    if found and found.group(1).strip() not in ("with an unrecognized custom error",):
        return found.group(1).strip()
    for cut in ("execution reverted: ", "VM Exception while processing transaction: reverted with reason string ",
                "VM Exception while processing transaction: revert ", "Error: "):
        text = text.replace(cut, "")
    text = text.strip(" '\"")
    if len(text) > 160:
        text = text[:157] + "..."
    return text or "The blockchain refused it."


class Chain:
    def __init__(self, rpc: str):
        self.rpc = rpc
        self.w3 = Web3(Web3.HTTPProvider(rpc, request_kwargs={"timeout": 30}))
        self._chain_id = None

    # ---------- network ----------
    def status(self):
        try:
            cid = self.chain_id
            return {"ok": True, "rpc": self.rpc, "chainId": cid, "name": NAMES.get(cid, f"Chain {cid}"),
                    "block": self.w3.eth.block_number, "local": cid in LOCAL, "explorer": EXPLORER.get(cid)}
        except Exception:
            self._chain_id = None
            return {"ok": False, "rpc": self.rpc, "chainId": None, "name": "Not connected", "block": None, "local": True, "explorer": None}

    @property
    def chain_id(self):
        if self._chain_id is None:
            self._chain_id = self.w3.eth.chain_id
        return self._chain_id

    @property
    def local(self):
        return self.chain_id in LOCAL

    def _read(self, fn, block):
        """Read from the chain. A public network has many computers and some are a few seconds
        behind, so when we ask about a brand-new block we try again until it is there."""
        for attempt in range(10):
            try:
                return fn(block or "latest")
            except Exception:
                if not block or attempt == 9:
                    raise
                time.sleep(1)

    def balance(self, address, block=None) -> int:
        address = Web3.to_checksum_address(address)
        return self._read(lambda b: self.w3.eth.get_balance(address, b), block)

    def gas_price(self) -> int:
        price = self.w3.eth.gas_price
        return price if self.local else price * 5 // 4     # the price can rise before the next block

    # ---------- sending ----------
    def send(self, account, tx: dict):
        """Fill in the details, sign with the account's key (in Python) and send.
        Returns the receipt after the block is mined."""
        tx = dict(tx)
        tx.setdefault("from", account.address)
        tx.setdefault("value", 0)
        tx["nonce"] = self.w3.eth.get_transaction_count(account.address, "pending")
        tx["chainId"] = self.chain_id
        tx["gasPrice"] = self.gas_price()
        if "gas" not in tx:
            try:
                tx["gas"] = int(self.w3.eth.estimate_gas(tx) * 1.15) + 5000
            except Exception as e:
                raise ValueError(reason(e))
        elif not self.local and tx["gas"] > 21000:
            tx["gas"] = tx["gas"] * 11 // 10
        signed = account.sign_transaction(tx)
        h = self.w3.eth.send_raw_transaction(signed.raw_transaction)
        receipt = self.w3.eth.wait_for_transaction_receipt(h, timeout=180)
        for _ in range(10):                                # wait until our node also knows this block
            if self.w3.eth.block_number >= receipt.blockNumber:
                break
            time.sleep(1)
        if receipt.status != 1:
            raise ValueError("The blockchain rejected the transaction. Hash: " + Web3.to_hex(h))
        return receipt

    def transfer_gas(self, sender, to, wei) -> int:
        """Gas for a plain ETH payment. It is not always 21,000: since the Glamsterdam upgrade the
        first payment to a brand-new address costs much more, so we ask the network."""
        try:
            gas = self.w3.eth.estimate_gas({"from": sender, "to": Web3.to_checksum_address(to), "value": wei})
        except Exception as e:
            raise ValueError(reason(e))
        return gas if gas <= 21000 else gas * 12 // 10

    def faucet(self, to, wei):
        """Local test networks only: Ganache/Hardhat give their first account lots of fake ETH."""
        accounts = self.w3.eth.accounts
        if not accounts:
            raise ValueError("This network has no test account to give ETH.")
        giver = next((a for a in accounts if self.balance(a) > wei * 2 and a.lower() != to.lower()), None)
        if not giver:
            raise ValueError("No test account has enough ETH.")
        h = self.w3.eth.send_transaction({"from": giver, "to": Web3.to_checksum_address(to), "value": wei})
        return self.w3.eth.wait_for_transaction_receipt(h, timeout=60), giver

    # ---------- the vault contract ----------
    def vault(self, address):
        return self.w3.eth.contract(address=Web3.to_checksum_address(address), abi=VAULT["abi"])

    def deploy_vault(self, account, root: bytes, depth: int, deposit_wei: int):
        factory = self.w3.eth.contract(abi=VAULT["abi"], bytecode=VAULT["bytecode"])
        tx = factory.constructor(root, depth).build_transaction({"from": account.address, "value": deposit_wei, "gasPrice": self.gas_price()})
        return self.send(account, tx)

    def call_tx(self, account, fn, value=0):
        """Build a contract-function transaction (gas is estimated here; a revert raises with its reason)."""
        try:
            return fn.build_transaction({"from": account.address, "value": value, "gasPrice": self.gas_price()})
        except Exception as e:
            raise ValueError(reason(e))

    def dry_run(self, account, fn):
        """Ask the blockchain 'would this work?' without sending anything (no gas is spent)."""
        try:
            fn.call({"from": account.address})
            return True, "Accepted"
        except Exception as e:
            return False, reason(e)

    def vault_state(self, address, block=None):
        f = self.vault(address).functions
        ask = lambda fn: self._read(lambda b: fn.call(block_identifier=b), block)
        return {"root": ask(f.root()), "depth": ask(f.depth()), "keyIndex": ask(f.keyIndex()),
                "nonce": ask(f.nonce()), "balance": self.balance(address, block)}

    def is_vault(self, address):
        try:
            code = self.w3.eth.get_code(Web3.to_checksum_address(address))
            if len(code) < 100:
                return False
            self.vault_state(address)
            return True
        except Exception:
            return False
