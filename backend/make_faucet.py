"""
Makes a new, empty wallet for the live website. It gives free Sepolia test ETH to visitors.
Run once:  python backend/make_faucet.py

1. Copy the ADDRESS into a Sepolia faucet, to fill it with test ETH.
2. Copy the PRIVATE KEY into the hosting site as LW_FAUCET_KEY. Don't put it in GitHub or in a chat.
Never send real ETH to this wallet.
"""
from eth_account import Account

a = Account.create()
print("ADDRESS     (fill this with Sepolia test ETH):", a.address)
print("PRIVATE KEY (put in LW_FAUCET_KEY, keep secret):", "0x" + a.key.hex().removeprefix("0x"))
