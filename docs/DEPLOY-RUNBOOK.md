# MONAD | Gate — Deploy Runbook (event day)

**Every command below was dry-run end-to-end on a local anvil chain against Tejas's
`agent/hackathon-mvp` branch and verified working.** Only the RPC and the keys change for testnet.

Target repo/layout: `Taurus-Ai-Corp/MONAD-Gate-` → contract lives in `contracts/`, not the repo root.

---

## 0. Why two wallets (non-negotiable)

The shipped contract rejects `agent == principal`:

```solidity
if (agent == principal) revert PrincipalIsAgent();
```

The PRD's "same wallet for speed" shortcut **no longer works**. You need two distinct
keys, and **both** need testnet MON — the principal pays for `registerAgent` + `setPolicy`,
the agent pays for `executeGated`.

The faucet is the long pole (social sign-in). Do this first.

---

## 1. Generate two burners

```bash
export PATH="$HOME/.foundry/bin:$PATH"
cast wallet new     # run TWICE — once for PRINCIPAL, once for AGENT
```

Put them in `.env` (gitignored — never commit, never paste into chat):

```bash
MONAD_RPC_URL=https://testnet-rpc.monad.xyz
PRINCIPAL_KEY=0x...
PRINCIPAL_ADDR=0x...
AGENT_KEY=0x...
AGENT_ADDR=0x...
```

### Funding: use the faucet ONCE, then transfer

The faucet claim is gated behind a Cloudflare Turnstile checkbox, so each claim needs a
human click. You do not need two claims. Fund the principal from the faucet, then send the
agent its gas directly — no CAPTCHA, one command.

```bash
set -a && source .env && set +a

# principal funds the agent (agent only needs gas for executeGated)
cast send $AGENT_ADDR --value 1ether \
  --rpc-url $MONAD_RPC_URL --private-key $PRINCIPAL_KEY

cast balance $PRINCIPAL_ADDR --rpc-url $MONAD_RPC_URL --ether
cast balance $AGENT_ADDR     --rpc-url $MONAD_RPC_URL --ether   # must ALSO be non-zero
```

> `--value 1ether` is the wei unit name; on Monad it sends 1 MON. 1 MON is far more than
> enough — `executeGated` costs ~50k gas.

---

## 2. Get the code

```bash
git clone --branch agent/hackathon-mvp \
  https://github.com/Taurus-Ai-Corp/MONAD-Gate-.git monad-gate
cd monad-gate/contracts
forge build && forge test        # expect: 14 passed, 0 failed
```

No `forge install` needed — the repo vendors no dependencies (the `Vm` interface is
hand-rolled in the tests and deploy script). A clean clone builds offline.

---

## 3. Confirm the network before spending anything

```bash
cast chain-id --rpc-url $MONAD_RPC_URL     # expect 10143
```

If a mentor says use a different RPC or mainnet, believe the mentor, not this file.

---

## 4. Deploy

```bash
cd contracts
forge create src/MonadGate.sol:MonadGate \
  --rpc-url $MONAD_RPC_URL \
  --private-key $PRINCIPAL_KEY \
  --broadcast
```

Copy the `Deployed to:` address → `export GATE=0x...` and add `GATE_CONTRACT=` to `.env`.

### Then set the address in two places — only ONE of them is committed

**Commit this one** (tracked, safe, no secrets):
```jsonc
// packages/abi/addresses.json
"gate": "0xYOUR_ADDRESS"      // currently ""
```

**Do NOT commit this one** — `ui/.env` is gitignored (`.env` / `.env.*`, only
`!.env.example` whitelisted), untracked, and local to your disk. Set it, then restart Vite.
Leave `ui/.env.example` blank as it is.
```bash
# ui/.env   <-- LOCAL ONLY, never committed
VITE_GATE_ADDRESS=0xYOUR_ADDRESS
```

---

## 5. Wire up the demo agent

```bash
ACTION=$(cast keccak "TRANSFER_MOCK")
# 0x51eb1c386950e1c31f854f7cb2a140bf1b0ce3b0ad0d1f1f8ae197e77912cdc1
# verified identical to addresses.json -> actionIdTransferMock

# register — PRINCIPAL signs
cast send $GATE "registerAgent(address,address,string)" \
  $AGENT_ADDR $PRINCIPAL_ADDR "Atlas" \
  --rpc-url $MONAD_RPC_URL --private-key $PRINCIPAL_KEY

# policy, cap = 10 — PRINCIPAL signs
cast send $GATE "setPolicy(address,uint256,bytes32,bool)" \
  $AGENT_ADDR 10 $ACTION true \
  --rpc-url $MONAD_RPC_URL --private-key $PRINCIPAL_KEY
```

---

## 6. The demo path (AGENT signs these, not the principal)

> **Generate a FRESH resultHash for every attempt.** A *successful* `executeGated`
> permanently burns that hash for that agent (`ResultAlreadyAttested`). Rehearsing the
> allow beat with a fixed hash is the single most likely way to break the live demo.
> Denials do **not** burn the hash — verified.

```bash
H=$(cast keccak "demo-$(date +%s)")

# BEAT 3 — DENY (amount 100 > cap 10)
cast send $GATE "executeGated(bytes32,uint256,bytes32)" $ACTION 100 $H \
  --rpc-url $MONAD_RPC_URL --private-key $AGENT_KEY
# -> SpendCapExceeded(100, 10)   [verified decoding]

# BEAT 4 — ALLOW (amount 5 <= cap 10)
H2=$(cast keccak "demo-$(date +%s)-allow")
cast send $GATE "executeGated(bytes32,uint256,bytes32)" $ACTION 5 $H2 \
  --rpc-url $MONAD_RPC_URL --private-key $AGENT_KEY
# -> status 1, emits ActionAttested

# BEAT 4b — PROVE
cast call $GATE "attestationNonce()(uint256)" --rpc-url $MONAD_RPC_URL
echo "https://testnet.monadvision.com/tx/<paste allow tx hash>"
```

---

## 7. Decision: should the DENY be visible on the explorer?

**By default it is not.** The deny fails at *gas estimation*, client-side — no transaction
is ever broadcast, so there is no hash and nothing on MonadVision. Beat 3 is proven by the
UI error message and the Foundry tests only.

To force the refusal onto the chain as a permanent artifact, skip estimation:

```bash
cast send $GATE "executeGated(bytes32,uint256,bytes32)" $ACTION 100 $H \
  --rpc-url $MONAD_RPC_URL --private-key $AGENT_KEY \
  --gas-limit 200000
```

Verified on anvil: this mines a real transaction with `status 0 (failed)`, ~31k gas,
`attestationNonce` unchanged, and the resultHash **not** burned. Costs a little gas and
puts a red/failed tx on your explorer page.

**Unverified:** whether MonadVision decodes the custom error name on a failed tx. Check
this once on testnet before deciding to show it on stage.

---

## 8. Kill switch (judges ask this)

```bash
cast send $GATE "setPolicy(address,uint256,bytes32,bool)" \
  $AGENT_ADDR 10 $ACTION false \
  --rpc-url $MONAD_RPC_URL --private-key $PRINCIPAL_KEY
# agent's next executeGated -> PolicyInactive()
```

---

## 9. Pre-stage checklist

- [ ] `cast chain-id` = 10143
- [ ] BOTH burners funded
- [ ] `forge test` = 14 passed
- [ ] `gate` address committed to `addresses.json` AND `ui/.env`
- [ ] UI decodes the deny into readable text (see REVIEW-FINDINGS.md §2 — **currently broken**)
- [ ] Allow beat run once with a throwaway hash; a FRESH hash reserved for stage
- [ ] One successful MonadVision tx open in a backup tab
- [ ] Backup video recorded
