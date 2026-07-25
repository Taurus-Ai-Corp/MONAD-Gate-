# MONAD | Gate — the five questions, paced

**Integrates:** `research/MONAD-BLITZ-GATE-RESEARCH-2026-07-23.md` §4 + §5 · `SHOWCASE-DEMO-QA-SCRIPT.md`
**Verified against:** on-chain state, 2026-07-25
**Pacing:** Q1→5 · Q2→5 · Q3→7 · Q4→7 · Q5→9 spoken lines (33 total, ≈3 min)

Every line below is checkable. Nothing here claims PQC, Hedera, x402, DORA, or quantum.

**Ground truth used:** contract `0x7feaAb7D9634E6F614e28a42E800E6a7237d37C2`, Monad testnet 10143 ·
agent `0xd00e55Da…2030` bound to principal `0xae06174F…8071`, label "Atlas" · policy cap 10,
action `keccak256("TRANSFER_MOCK")`, active · `attestationNonce == 1` · no owner, no admin,
no upgrade path · 14 Foundry tests · runtime bytecode verified byte-identical to source.

---

## Q1 — Who is the agent? *(5 lines)*

1. The agent is a wallet address, and on Monad it is a registered object, not a nickname in our database.
2. `0xd00e…2030` is registered under the label "Atlas", bound to the human principal `0xae06…8071`.
3. The binding is consented — `registerAgent` reverts unless the principal signs it themselves, so nobody can name you as liable for their bot.
4. The contract also refuses `agent == principal`, so the actor and the accountable party can never collapse into one address.
5. If the agent key leaks, the principal calls `rotateAgent` and the identity moves without losing the binding.

**Why this line-up:** answers the Monad gap word *Identity*. Line 3 is the one that matters — say it slowly.

---

## Q2 — What is it allowed to do? *(5 lines)*

1. Authority is a policy the principal sets on-chain: a spend cap, exactly one allowed action type, and an active flag.
2. Atlas is capped at 10 units of the action `TRANSFER_MOCK`, and nothing else.
3. Only the principal can change that — the agent cannot widen its own authority, and `setPolicy` reverts `NotPrincipal` if it tries.
4. `active = false` is the kill switch, and it takes effect on the agent's very next action with no cooperation from the agent.
5. These are abstract policy units, not MON — the gate authorizes, it deliberately does not custody.

**Why this line-up:** answers *Resources* and *Coordinate*. Line 5 pre-empts the "is that real money?"
question before a judge asks it. Never say "10 MON" — the contract transfers no value and the
NatSpec says so.

---

## Q3 — What did it actually do? *(7 lines)*

1. Every action that passes the gate emits an `ActionAttested` event on Monad with the agent, the principal, the action, the amount, and a result hash.
2. It also returns a deterministic `attestationId`, domain-separated by chain id, contract address and a nonce, so no two attestations can collide.
3. You can open it on the explorer right now — there is one attestation live on testnet.
4. Now the honest boundary, because this is where most agent demos overclaim.
5. The attestation proves the policy was evaluated and passed at a public timestamp — it proves **authorization, not execution**.
6. The result hash is supplied by the agent, so it commits the agent to a value it cannot later change; it does not prove the work happened.
7. Binding that hash to real work product is the next build, and I would rather tell you that than have you find it.

**Why this line-up:** answers *Prove* — the weakest of the six gap words, so it gets the honest
caveat rather than a claim. Lines 4–7 are what separate this from a demo that dies in Q&A.
Research §5 anticipated "hash of decision **+ policy id**"; the shipped event carries no policy id —
do not claim one.

---

## Q4 — Who pays when it fails? *(7 lines)*

1. The principal does, and that is the entire point of the design.
2. An agent cannot be liable for anything — it has no assets, no legal personality, and nothing to lose, so punishing it is meaningless.
3. So we do the opposite: we make a human or a legal entity provably accountable for the agent.
4. This is not a new idea, it is agency law — a principal grants authority, is bound by acts within it, and is not bound by acts outside it.
5. The contract encodes exactly that: inside the cap it attests, outside the cap it reverts, and a revert binds nobody.
6. What we prove is that the principal **accepted** that exposure — they signed the registration themselves.
7. What we do not prove is that the address is a particular legal person; that is a KYC layer we have not built, and on-chain consent is evidence a court would weigh, not a judgment.

**Why this line-up:** the strongest conceptual answer you have, and the one nobody else at a Blitz
will give. Line 4 is the differentiator — it reframes the product from "policy engine" to
"liability instrument". Line 7 keeps it honest.

---

## Q5 — Can a third party verify without trusting the agent host? *(9 lines)*

1. Mostly yes, and I will be precise about the "mostly".
2. The gate runs on Monad, not on our server, so the decision is not something we can assert after the fact.
3. Anyone can read the registration, the policy, and every attestation from any Monad RPC — they never have to talk to us.
4. The contract has **no owner, no admin function, and no upgrade path** — we cannot override a policy, pause it, or rewrite history, and neither can anyone else.
5. That absence is the strongest thing in the repo; most agent-wallet projects have a backdoor and this one provably does not.
6. The runtime bytecode is verified byte-for-byte against the source commit.
7. Here is what is still missing: the source is not yet published on the explorer, so today you are verifying against a build we did, not one you did.
8. And denials leave no trace — a refused action reverts, so the chain records what passed, not what was blocked, which means the audit trail has survivorship bias.
9. Publishing source verification is hours of work, and recording denials is a design change; both are on the list, and until then I will not call this a complete audit trail.

**Why this line-up:** the question that decides whether an institution deploys, hence 9 lines.
Lines 4–5 are the strongest claim in the entire pitch — lead with them if time is short.
Lines 7–9 are the caveats; a security judge will find them anyway, and volunteering them converts
a weakness into a credibility signal.

---

## Deltas from the research file — know these before you speak

The research doc (2026-07-23) predates the build. Four assumptions did not survive:

| Research §5 said | What shipped | Say instead |
|---|---|---|
| Attestation = "hash of decision **+ policy id**" | Event has no `policyId` field | "agent, principal, action, amount, result hash" |
| "Reputation — score from historical attestations (stub OK)" | Only a **global** `attestationNonce`; no per-agent count | Do not claim reputation. It is the one gap word with nothing behind it. |
| "Spend / tool budget caps" | Cap is an **abstract integer**; no value moves | "authorization cap", never "spend" in dollars or MON |
| Principal and agent could share a wallet for speed | Contract reverts `PrincipalIsAgent` | Two funded wallets, always |

**Unchanged and still true:** the Monad gap framing (§1), the billion-dollar question (§4), the
positioning line — *"Monad made the EVM fast enough for agent loops; MONAD | Gate makes agent loops
safe enough to show a principal."*

---

## If you only get 30 seconds

> Register who the agent is and who is liable — with the liable party's own signature.
> Set what it may do. The chain refuses the rest. Every pass leaves a receipt anyone can read,
> on a contract with no admin key, including ours.
