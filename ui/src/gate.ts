import { AbiCoder, BrowserProvider, Contract, id, keccak256, toUtf8Bytes } from "ethers";
import gateAbi from "../../packages/abi/gate.json";

export const CHAIN_ID = 10143;
export const CHAIN_HEX = "0x279f";
export const ACTION_ID = id("TRANSFER_MOCK");
export const EXPLORER =
  import.meta.env.VITE_EXPLORER_BASE || "https://testnet.monadvision.com";
export const GATE_ADDRESS = import.meta.env.VITE_GATE_ADDRESS || "";

declare global {
  interface Window {
    ethereum?: {
      request(args: { method: string; params?: unknown[] | object }): Promise<unknown>;
    };
  }
}

export async function connectWallet() {
  if (!window.ethereum) throw new Error("Install MetaMask or Rabby to use live mode.");
  await window.ethereum.request({
    method: "wallet_addEthereumChain",
    params: [
      {
        chainId: CHAIN_HEX,
        chainName: "Monad Testnet",
        nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 },
        rpcUrls: [import.meta.env.VITE_RPC_URL || "https://testnet-rpc.monad.xyz"],
        blockExplorerUrls: [EXPLORER],
      },
    ],
  });
  const provider = new BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  return { provider, signer, address: await signer.getAddress() };
}

export function gateContract(signer: Awaited<ReturnType<typeof connectWallet>>["signer"]) {
  if (!GATE_ADDRESS) throw new Error("Set VITE_GATE_ADDRESS to enable live mode.");
  return new Contract(GATE_ADDRESS, gateAbi, signer);
}

export function resultHash(agent: string, amount: number) {
  return keccak256(toUtf8Bytes(`${agent}:TRANSFER_MOCK:${amount}:${Date.now()}`));
}

export function shortAddress(value: string) {
  if (value.length < 12) return value;
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

/**
 * Turn a MonadGate revert into human copy for the decision card.
 *
 * Two decode paths, deliberately. `err.revert` is populated by ethers only when the
 * error is present in the ABI — so if packages/abi/gate.json is ever regenerated
 * without the error entries, that path silently returns null. The selector fallback
 * below decodes straight from the raw revert data and does not depend on the ABI at
 * all, so the deny beat keeps rendering correctly either way.
 */
const ERROR_SELECTORS: Record<string, { name: string; types: string[] }> = {
  "0xd92e233d": { name: "ZeroAddress", types: [] },
  "0x83bcfb47": { name: "AgentNotRegistered", types: [] },
  "0x789a70b0": { name: "NotPrincipal", types: [] },
  "0x7a9204f4": { name: "PolicyInactive", types: [] },
  "0x829e3733": { name: "ActionNotAllowed", types: [] },
  "0x605cd727": { name: "SpendCapExceeded", types: ["uint256", "uint256"] },
  "0x0ca9970e": { name: "AgentAlreadyRegistered", types: ["address"] },
  "0xf8411466": { name: "PrincipalIsAgent", types: [] },
  "0x3fcfedb4": { name: "ResultAlreadyAttested", types: ["address", "bytes32"] },
};

function extractRevert(err: unknown): { name: string; args: unknown[] } | null {
  const e = err as Record<string, any>;
  // Path 1: ethers decoded it for us (requires the error to be in the ABI).
  const r = e?.revert ?? e?.error?.revert ?? e?.info?.error?.revert;
  if (r?.name) return { name: r.name, args: Array.from(r.args ?? []) };

  // Path 2: selector match on raw data. Works with no ABI knowledge at all.
  const raw: unknown =
    e?.data ?? e?.error?.data ?? e?.info?.error?.data ?? e?.error?.error?.data;
  const hex = typeof raw === "string" ? raw : (raw as any)?.data;
  if (typeof hex !== "string" || !hex.startsWith("0x") || hex.length < 10) return null;
  const hit = ERROR_SELECTORS[hex.slice(0, 10).toLowerCase()];
  if (!hit) return null;
  if (hit.types.length === 0) return { name: hit.name, args: [] };
  try {
    const decoded = AbiCoder.defaultAbiCoder().decode(hit.types, "0x" + hex.slice(10));
    return { name: hit.name, args: Array.from(decoded) };
  } catch {
    return { name: hit.name, args: [] };
  }
}

export function gateErrorMessage(err: unknown): string {
  const e = err as Record<string, any>;
  if (e?.code === "ACTION_REJECTED") return "Cancelled in wallet — no transaction sent.";

  const revert = extractRevert(err);
  switch (revert?.name) {
    case "SpendCapExceeded":
      return `Denied: size ${revert.args[0]} exceeds policy cap ${revert.args[1]}`;
    case "ActionNotAllowed":
      return "Denied: this action type is not on the policy allowlist";
    case "PolicyInactive":
      return "Denied: the principal has paused this policy";
    case "AgentNotRegistered":
      return "Denied: this wallet is not a registered agent";
    case "NotPrincipal":
      return "Denied: only the principal may change policy";
    case "ResultAlreadyAttested":
      return "Denied: this exact result was already attested — generate a fresh result hash";
    case "AgentAlreadyRegistered":
      return "Denied: that agent address is already registered";
    case "PrincipalIsAgent":
      return "Denied: an agent cannot be its own principal";
    case "ZeroAddress":
      return "Denied: zero address is not allowed";
  }
  const msg = e?.shortMessage ?? e?.message;
  return typeof msg === "string" ? msg : "Denied by the gate contract.";
}

/** Selector for the revert, for the POLICY_REVERT chip. Null if not a known gate error. */
export function gateErrorCode(err: unknown): string | null {
  const revert = extractRevert(err);
  if (!revert) return null;
  return revert.args.length ? `${revert.name}(${revert.args.join(", ")})` : `${revert.name}()`;
}
