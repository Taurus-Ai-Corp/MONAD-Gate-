/* MONAD | Gate — live read-only calls against the deployed contract.
   No wallet, no signing, no transaction. Every result on the page is the real
   contract evaluating real chain state via eth_call. */

export const RPC   = "https://testnet-rpc.monad.xyz";
export const GATE  = "0x6e93CE34DB89Cf14C1846Ea65967f5506477F908";
const AGENT = "0xd00e55Da854b53F02Ff0fe8DD6a35f68a14E2030";
const PRINCIPAL = "0xae06174FFd44850FAC43cf8F7D0ECB0848678071";
const STRANGER  = "0x000000000000000000000000000000000000dEaD";
// Real keccak256 digests. Verify either with: cast keccak "TRANSFER_MOCK"
export const ACTION_TRANSFER_MOCK  = "51eb1c386950e1c31f854f7cb2a140bf1b0ce3b0ad0d1f1f8ae197e77912cdc1";
export const ACTION_DRAIN_TREASURY = "a38713831a0865628331f88fa7be780ac367bb9945d0c49d3793d354fdc12d21";
// MonadScan (Etherscan-built) is used rather than MonadVision: the latter sits
// behind a Cloudflare challenge and 403s non-browser clients.
export const EXPLORER = "https://testnet.monadscan.com";
export const RPC_FALLBACK = "https://rpc.ankr.com/monad_testnet";
// Independent source-verification registry. A third party we do not control,
// answering "is the deployed bytecode really this source?".
export const SOURCIFY = "https://sourcify-api-monad.blockvision.org";
// A real, mined ActionAttested — block 48064719, amount 5 against a cap of 10.
// eth_call evaluates but never settles, so this is what a settled one looks like.
export const SETTLED_TX = "0x3f710906295a12e8c6a344b5c09b06f89576017b23a2e8076a55f67360eca08c";
export const CHAIN_ID = 10143;

const SEL = {
  agents:           "0xfd66091e",
  policies:         "0x20e98698",
  attestationNonce: "0x302f63b9",
  executeGated:     "0x2da06aef",
  setPolicy:        "0x3720eb2b",
};

/* Custom errors, keyed by 4-byte selector. Decoded locally — no ABI needed. */
const ERRORS = {
  "605cd727": { name: "SpendCapExceeded", args: ["uint256", "uint256"],
    human: a => `Denied — size ${a[0]} exceeds the policy cap of ${a[1]}` },
  "789a70b0": { name: "NotPrincipal", args: [],
    human: () => "Denied — only the principal may do that" },
  "7a9204f4": { name: "PolicyInactive", args: [],
    human: () => "Denied — the principal has paused this agent" },
  "829e3733": { name: "ActionNotAllowed", args: [],
    human: () => "Denied — that action is not on the allowlist" },
  "83bcfb47": { name: "AgentNotRegistered", args: [],
    human: () => "Denied — this wallet is not a registered agent" },
  "f8411466": { name: "PrincipalIsAgent", args: [],
    human: () => "Denied — an agent cannot be its own principal" },
  "0ca9970e": { name: "AgentAlreadyRegistered", args: ["address"],
    human: () => "Denied — that agent address is already registered" },
  "3fcfedb4": { name: "ResultAlreadyAttested", args: ["address", "bytes32"],
    human: () => "Denied — that result hash was already attested" },
  "d92e233d": { name: "ZeroAddress", args: [],
    human: () => "Denied — zero address is not allowed" },
};

/* ---------- encoding helpers (fixed-size types only) ----------
   ABI returns and revert payloads are sequences of 32-byte words. Read them by
   index rather than by character offset so the mapping to tuple slots is obvious. */
const strip = h => (h || "").replace(/^0x/, "");
const word = (hex, n) => strip(hex).slice(n * 64, n * 64 + 64);
const pad32 = h => strip(h).padStart(64, "0");
const addr32 = a => pad32(strip(a).toLowerCase());
const num32 = n => pad32(BigInt(n).toString(16));
const bool32 = b => pad32(b ? "1" : "0");
function randomBytes32() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

/* ---------- JSON-RPC ----------
   Two things matter here and both are about a live demo on conference wifi:
   a request must never hang forever behind a spinner, and one flaky endpoint
   must not end the demo. So: hard timeout, then fall back to a second RPC. */
const TIMEOUT_MS = 6000;

// Which endpoint we're currently using. Sticky on purpose: once the primary has
// failed, every later call goes straight to the backup. Without this, six button
// presses on a dead primary would each pay the full timeout — ~36s of silence in
// front of an audience — instead of paying it once.
let active = RPC;
let nextId = 1;

async function post(url, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function rpc(method, params) {
  const body = { jsonrpc: "2.0", id: nextId++, method, params };
  try {
    return await post(active, body);
  } catch (primaryError) {
    const backup = active === RPC ? RPC_FALLBACK : RPC;
    try {
      const out = await post(backup, body);
      active = backup;          // it answered — stay here for the rest of the session
      return out;
    } catch {
      throw primaryError;
    }
  }
}

/**
 * Read-only call. Returns:
 *   { ok:true,  raw }                       on success
 *   { ok:false, error, name, human, raw }   on a decoded contract revert
 *   { ok:false, network:true, human }       if the RPC itself failed
 */
async function ethCall(from, data) {
  let j;
  try {
    j = await rpc("eth_call", [{ from, to: GATE, data }, "latest"]);
  } catch (e) {
    const timedOut = e?.name === "AbortError";
    return {
      ok: false, network: true,
      human: timedOut
        ? `No answer from either RPC within ${TIMEOUT_MS / 1000}s — the network, not the contract.`
        : "Both RPC endpoints are unreachable — the network, not the contract.",
    };
  }
  if (j.result !== undefined) return { ok: true, raw: j.result };

  // A raw JSON-RPC node returns error.data as a hex string. Some providers nest
  // it one level deeper; normalise both to a string here so `raw` is never an object.
  const d = j.error?.data;
  const revert = typeof d === "string" ? d : (d?.data ?? "");
  const hex = strip(revert);
  const sel = hex.slice(0, 8).toLowerCase();
  const spec = ERRORS[sel];
  if (!spec) {
    return { ok: false, human: j.error?.message || "Reverted", name: "reverted", raw: revert };
  }
  const args = hex.slice(8);
  const vals = spec.args.map((t, i) => {
    const w = word(args, i);
    return t === "uint256" ? BigInt("0x" + (w || "0")).toString()
         : t === "address" ? "0x" + w.slice(24)
         : "0x" + w;
  });
  return {
    ok: false, name: spec.name, args: vals, raw: revert,
    human: spec.human(vals),
    signature: `${spec.name}(${vals.join(", ")})`,
  };
}

/* ---------- the five scenarios ---------- */
export const gate = {
  /** Agent asks to act at `amount` against its policy. */
  request: (amount, action = ACTION_TRANSFER_MOCK) =>
    ethCall(AGENT, SEL.executeGated + pad32(action) + num32(amount) + randomBytes32()),

  /** The agent tries to raise its own cap — privilege escalation. */
  selfEscalate: (newCap = 1000) =>
    ethCall(AGENT, SEL.setPolicy + addr32(AGENT) + num32(newCap) + pad32(ACTION_TRANSFER_MOCK) + bool32(true)),

  /** A stranger registers a bot naming someone else as the liable principal. */
  impersonate: () =>
    ethCall(STRANGER,
      "0xdbb56318" + addr32(STRANGER) + addr32(PRINCIPAL) + num32(96) + num32(8) +
      "6576696c2d626f74".padEnd(64, "0")),

  /* ---------- live state reads ---------- */
  async state() {
    const [nonce, ag, pol] = await Promise.all([
      ethCall(AGENT, SEL.attestationNonce),
      ethCall(AGENT, SEL.agents + addr32(AGENT)),
      ethCall(AGENT, SEL.policies + addr32(AGENT)),
    ]);
    // Partial success beats three em-dashes: fill in whatever answered.
    const out = { ok: nonce.ok || ag.ok || pol.ok };
    if (!out.ok) return out;
    const asAddress = w => "0x" + w.slice(24);
    const asBool = w => BigInt("0x" + w) === 1n;

    if (nonce.ok) out.attestations = BigInt(nonce.raw).toString();
    if (ag.ok) {
    // agents(address) -> (principal, label, registered); word 1 is the string offset
      out.principal  = asAddress(word(ag.raw, 0));
      out.registered = asBool(word(ag.raw, 2));
    }
    if (pol.ok) {
    // policies(address) -> (maxSpend, allowedActionId, active)
      out.maxSpend = BigInt("0x" + word(pol.raw, 0)).toString();
      out.actionId = "0x" + word(pol.raw, 1);
      out.active   = asBool(word(pol.raw, 2));
    }
    return out;
  },
};

export const short = a => a && a.length > 14 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a;
