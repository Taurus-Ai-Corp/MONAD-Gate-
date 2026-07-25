# Demo and pitch card

> The complete operational source of truth is `docs/DEMO-OPERATIONS.md`.
> Keep this short card aligned with it.

## Pre-demo checklist

- UI opens and the top-right badge says `Monad Testnet`.
- Default policy cap is `10` policy units.
- Default attempted action size is `100` policy units.
- If using live mode, wallet is a funded burner and `VITE_GATE_ADDRESS` is set.
- The connected wallet must be the **agent**, not the principal — the contract rejects
  `agent == principal` with `PrincipalIsAgent()`.

> **Units, not MON.** `maxSpend` and `amount` are abstract policy units — no decimals, no
> MON conversion, and the contract transfers no value. Say "size 100 against a cap of 10",
> never "100 MON". If a judge asks why: *"The gate authorizes; it deliberately doesn't
> custody. Composing it with a treasury executor is the next step."*
- Keep one successful MonadVision transaction open in a backup browser tab.
- Record the fail-to-pass flow once and keep the video locally.

## 90-second talk track

**0:00–0:15 — Problem**

“Agents can reason and call tools, but the moment they need to transact, we still lack identity, bounded authority, and accountability.”

**0:15–0:30 — Identity**

“This is Atlas, an agent wallet registered to its human principal. The agent may act, but the human stays on the hook.”

**0:30–0:50 — Deny**

Run the default size `100` action.

“Atlas asks for size 100. Its policy caps this action at 10. The gate contract itself
reverts — the refusal happens on Monad, not in our front-end.”

> In live mode the UI sends the transaction and renders the caught on-chain revert; the
> decision card shows `ON-CHAIN REVERT`. In demo mode (no wallet / no `VITE_GATE_ADDRESS`)
> the same card shows `LOCAL PREVIEW` — that is the offline fallback, and you should not
> describe it as an on-chain denial.

**0:50–1:10 — Allow**

Click **Set size to 5** and run the gate again.

“Now the same action is inside policy. It passes, and Gate creates an attestation binding the agent, principal, action, amount, and result.”

**1:10–1:25 — Prove**

Open the explorer link.

“This is not a dashboard claim. Here is the receipt on Monad.”

**1:25–1:30 — Close**

“We register the agent, set what it may do, block the rest, and leave a receipt on Monad.”

## Judge questions

**Why Monad?** Agent actions are frequent and parallel. Monad gives EVM compatibility while targeting the throughput and low latency an agent economy needs.

**Who signs?** The principal signs registration and policy changes. The agent signs the gated action.

**Does the contract move funds?** Not in this hackathon scope. It proves the permission boundary and creates an attestation immediately before an external action. A production executor can compose this gate with a treasury or tool.

**Can a principal revoke access?** Yes. `setPolicy(..., false)` pauses the agent policy.

**What prevents another wallet impersonating the agent?** `executeGated` reads identity and policy from `msg.sender`; only the registered agent wallet can generate its attestation.
