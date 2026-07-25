/* MONAD | Gate — live read-only calls against the deployed contract.
   No wallet, no signing, no transaction. Every result on the page is the real
   contract evaluating real chain state via eth_call. */

export const RPC   = "https://testnet-rpc.monad.xyz";
export const GATE  = "0x7feaAb7D9634E6F614e28a42E800E6a7237d37C2";
export const AGENT = "0xd00e55Da854b53F02Ff0fe8DD6a35f68a14E2030";
export const PRINCIPAL = "0xae06174FFd44850FAC43cf8F7D0ECB0848678071";
export const STRANGER  = "0x000000000000000000000000000000000000dEaD";
export const ACTION_TRANSFER_MOCK = "51eb1c386950e1c31f854f7cb2a140bf1b0ce3b0ad0d1f1f8ae197e77912cdc1";
// MonadScan (Etherscan-built) is used rather than MonadVision: the latter sits
// behind a Cloudflare challenge and 403s non-browser clients.
export const EXPLORER = "https://testnet.monadscan.com";
export const RPC_FALLBACK = "https://rpc.ankr.com/monad_testnet";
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

/* ---------- encoding helpers (fixed-size types only) ---------- */
const strip = h => (h || "").replace(/^0x/, "");
export const pad32 = h => strip(h).padStart(64, "0");
export const addr32 = a => pad32(strip(a).toLowerCase());
export const num32 = n => pad32(BigInt(n).toString(16));
export const bool32 = b => pad32(b ? "1" : "0");
export function randomBytes32() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

/* ---------- JSON-RPC ---------- */
async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
  });
  return res.json();
}

/**
 * Read-only call. Returns:
 *   { ok:true,  raw }                       on success
 *   { ok:false, error, name, human, raw }   on a decoded contract revert
 *   { ok:false, network:true, human }       if the RPC itself failed
 */
export async function ethCall(from, data) {
  let j;
  try {
    j = await rpc("eth_call", [{ from, to: GATE, data }, "latest"]);
  } catch (e) {
    return { ok: false, network: true, human: "Network unreachable — the RPC did not answer." };
  }
  if (j.result !== undefined) return { ok: true, raw: j.result };

  const revert = j.error?.data?.data || j.error?.data || "";
  const hex = typeof revert === "string" ? strip(revert) : "";
  const sel = hex.slice(0, 8).toLowerCase();
  const spec = ERRORS[sel];
  if (!spec) {
    return { ok: false, human: j.error?.message || "Reverted", name: "reverted", raw: revert };
  }
  const words = [];
  for (let i = 8; i + 64 <= hex.length; i += 64) words.push(hex.slice(i, i + 64));
  const vals = spec.args.map((t, i) =>
    t === "uint256" ? BigInt("0x" + (words[i] || "0")).toString()
    : t === "address" ? "0x" + (words[i] || "").slice(24)
    : "0x" + (words[i] || ""));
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
    const out = { ok: nonce.ok && ag.ok && pol.ok };
    if (!out.ok) return out;
    out.attestations = BigInt(nonce.raw).toString();
    const a = strip(ag.raw);
    out.principal = "0x" + a.slice(24, 64);
    out.registered = BigInt("0x" + a.slice(128, 192)) === 1n;
    const p = strip(pol.raw);
    out.maxSpend = BigInt("0x" + p.slice(0, 64)).toString();
    out.actionId = "0x" + p.slice(64, 128);
    out.active = BigInt("0x" + p.slice(128, 192)) === 1n;
    return out;
  },
};

export const short = a => a && a.length > 14 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a;
