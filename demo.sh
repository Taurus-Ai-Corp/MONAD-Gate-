#!/usr/bin/env bash
# MONAD | Gate — live demo against the deployed contract on Monad testnet.
# No private key. No wallet. No transaction. Every line below executes the REAL
# contract against REAL chain state via eth_call and prints the REAL result.
set -uo pipefail
export PATH="$HOME/.foundry/bin:$PATH"

RPC=${MONAD_RPC_URL:-https://testnet-rpc.monad.xyz}
GATE=${GATE_CONTRACT:-0x6e93CE34DB89Cf14C1846Ea65967f5506477F908}
AGENT=0xd00e55Da854b53F02Ff0fe8DD6a35f68a14E2030
PRINCIPAL=0xae06174FFd44850FAC43cf8F7D0ECB0848678071
STRANGER=0x000000000000000000000000000000000000dEaD
# keccak256("TRANSFER_MOCK") — a literal so the script needs no subprocess and
# no network before it can even print the scenario. Verify with:
#   cast keccak "TRANSFER_MOCK"
ACTION=0x51eb1c386950e1c31f854f7cb2a140bf1b0ce3b0ad0d1f1f8ae197e77912cdc1

B=$'\033[1m'; D=$'\033[2m'; R=$'\033[31m'; G=$'\033[32m'; Y=$'\033[33m'; C=$'\033[36m'; N=$'\033[0m'

say(){ printf "\n${B}%s${N}\n" "$1"; }
sub(){ printf "${D}%s${N}\n" "$1"; }
pause(){ [ "${NOPAUSE:-}" = "1" ] || read -r -p "$(printf "${D}  ↵${N} ")" _; }

# Map a custom-error selector to human text.
explain(){
  case "$1" in
    605cd727) printf 'SpendCapExceeded(%d, %d)\n' "0x${2:0:64}" "0x${2:64:64}" ;;
    789a70b0) echo "NotPrincipal — only the principal may do that" ;;
    7a9204f4) echo "PolicyInactive — the principal paused this agent" ;;
    829e3733) echo "ActionNotAllowed — action is not on the allowlist" ;;
    83bcfb47) echo "AgentNotRegistered — this wallet is not a registered agent" ;;
    f8411466) echo "PrincipalIsAgent — an agent cannot be its own principal" ;;
    0ca9970e) echo "AgentAlreadyRegistered" ;;
    3fcfedb4) echo "ResultAlreadyAttested — that result hash was already used" ;;
    d92e233d) echo "ZeroAddress" ;;
    *)        echo "reverted (selector 0x$1)" ;;
  esac
}

# Run an eth_call; print DENIED + decoded reason, or ALLOWED + return value.
try(){
  local label="$1"; shift
  local out rc
  out=$(cast call "$GATE" "$@" --rpc-url "$RPC" 2>&1); rc=$?
  if [ $rc -eq 0 ]; then
    printf "  ${G}ALLOWED${N}  %s\n" "$label"
    printf "  ${D}         attestation id %s${N}\n" "${out:0:18}…"
  else
    local hex sel args
    hex=$(printf '%s' "$out" | grep -oE '0x[0-9a-fA-F]{8,}' | tail -1)
    sel=${hex:2:8}; args=${hex:10}
    printf "  ${R}DENIED${N}   %s\n" "$label"
    printf "  ${R}         %s${N}\n" "$(explain "$sel" "$args")"
  fi
}

clear
printf "${B}MONAD | Gate${N}  ${D}— live on Monad testnet, chain 10143${N}\n"
printf "${D}contract %s${N}\n" "$GATE"
printf "${D}no private key is used; nothing is signed; no transaction is sent${N}\n"

# ─────────────────────────────────────────────────────────────
say "Scenario — an overnight treasury rebalance bot"
sub "A fund runs a bot that rebalances every hour. Tonight the model glitches."
pause

say "1 · Identity — who is the bot, and who is on the hook?"
printf "  agent      %s\n" "$AGENT"
cast call "$GATE" "agents(address)(address,string,bool)" "$AGENT" --rpc-url "$RPC" \
  | paste -sd' ' - | sed 's/^/  principal  /'
sub "  The principal registered this binding with their own signature."
sub "  Nobody can name a third party as liable for their bot."
pause

say "2 · Policy — what is it allowed to do?"
cast call "$GATE" "policies(address)(uint256,bytes32,bool)" "$AGENT" --rpc-url "$RPC" \
  | paste -sd' ' - | sed 's/^/  cap · action · active   /'
pause

say "3 · The bot glitches and asks for 10× its limit"
try "size 100 against a cap of 10" \
    "executeGated(bytes32,uint256,bytes32)" "$ACTION" 100 "$(cast keccak "run-$$-a")" --from "$AGENT"
sub "  The chain refused. Not our front-end — the contract."
pause

say "4 · Same bot, same action, inside policy"
try "size 5 against a cap of 10" \
    "executeGated(bytes32,uint256,bytes32)" "$ACTION" 5 "$(cast keccak "run-$$-b")" --from "$AGENT"
pause

say "5 · The bot is compromised and tries to raise its own cap to 1000"
try "agent calls setPolicy on itself" \
    "setPolicy(address,uint256,bytes32,bool)" "$AGENT" 1000 "$ACTION" true --from "$AGENT"
sub "  An agent cannot widen its own authority. Only the principal can."
pause

say "6 · A stranger tries to pin liability on someone else"
try "stranger registers a bot naming $PRINCIPAL as principal" \
    "registerAgent(address,address,string)" "$STRANGER" "$PRINCIPAL" "evil-bot" --from "$STRANGER"
sub "  Liability has to be accepted, not assigned. This is the whole product."
pause

say "7 · The bot tries an action that was never delegated"
try "calls DRAIN_TREASURY instead of TRANSFER_MOCK" \
    "executeGated(bytes32,uint256,bytes32)" "$(cast keccak "DRAIN_TREASURY")" 5 "$(cast keccak "run-$$-c")" --from "$AGENT"
pause

say "8 · Proof — what passed is on the public record"
printf "  attestations so far  %s\n" "$(cast call "$GATE" "attestationNonce()(uint256)" --rpc-url "$RPC")"
printf "  ${C}https://testnet.monadscan.com/address/%s${N}\n" "$GATE"
sub "  A third party reads this without trusting our laptop."
sub "  The contract has no owner, no admin, and no upgrade path — including for us."

printf "\n${B}Register who the agent is and who is liable. Set what it may do.${N}\n"
printf "${B}The chain refuses the rest.${N}\n\n"
