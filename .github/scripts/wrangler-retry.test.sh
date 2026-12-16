#!/usr/bin/env bash
# Tests for wrangler-retry.sh with a stand-in for npx: no network, no secrets.
# Run: bash .github/scripts/wrangler-retry.test.sh [path/to/wrangler-retry.sh]
set -u
SCRIPT="${1:-$(cd "$(dirname "$0")" && pwd)/wrangler-retry.sh}"
ROOT=$(mktemp -d); trap 'rm -rf "$ROOT"' EXIT
mkdir -p "$ROOT/bin" "$ROOT/demo-crm-hr"

# The stand-in for `npx --yes wrangler@X <args>`. It counts tries in $FAKE_COUNT.
cat > "$ROOT/bin/npx" <<'NPX'
#!/usr/bin/env bash
n=$(( $(cat "$FAKE_COUNT" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$FAKE_COUNT"
stdin=""; [ -t 0 ] || stdin=$(cat)
echo "args: $*" >> "$FAKE_ARGS"; printf '%s\n' "$stdin" >> "$FAKE_STDIN"
case "$FAKE_MODE" in
  pass-on-3) if [ "$n" -lt 3 ]; then printf '\033[31m✘ \033[41;31m[\033[41;97mERROR\033[41;31m]\033[0m A request to the Cloudflare API failed. [code: 10013]\n'; exit 1; fi
             echo "Deployed demo https://demo-crm-hr-api.truto.workers.dev"; exit 0 ;;
  always) echo "✘ [ERROR] A request to the Cloudflare API (/accounts/${CLOUDFLARE_ACCOUNT_ID:-acct}/workers/scripts/x) failed: 100% broken"; exit 1 ;;
  leak) echo "✘ [ERROR] bad value: $stdin token=$CLOUDFLARE_API_TOKEN"; echo "  more detail"; exit 1 ;;
esac
NPX
chmod +x "$ROOT/bin/npx"

export PATH="$ROOT/bin:$PATH" WRANGLER_VERSION=4.173.1 WRANGLER_RETRY_DELAY=0
fails=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fails=$((fails+1)); fi; }
setup() {
  W=$(mktemp -d "$ROOT/run.XXXXXX")
  export FAKE_COUNT=$W/count FAKE_ARGS=$W/args FAKE_STDIN=$W/stdin WRANGLER_LOG=$W/deploy.log RUNNER_TEMP=$W
  unset WRANGLER_STDIN_VAR DEMO_API_KEY CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID
}
# Called from another folder (the step's working folder), as the workflow does.
cd "$ROOT/demo-crm-hr"

setup; export FAKE_MODE=pass-on-3
out=$(bash "$SCRIPT" deploy 2>&1); rc=$?
check "passes on the third try" '[ $rc = 0 ] && [ "$(cat $FAKE_COUNT)" = 3 ]'
check "two warnings, no error" '[ "$(grep -c "^::warning" <<<"$out")" = 2 ] && ! grep -q "^::error" <<<"$out"'
check "warning holds the [ERROR] line, colour codes removed" 'grep "^::warning" <<<"$out" | head -1 | grep -q "✘ \[ERROR\] A request to the Cloudflare API failed. \[code: 10013\]"'
check "log holds only the try that passed (address readable)" '[ "$(grep -oE "https://[A-Za-z0-9.-]+\.workers\.dev" $WRANGLER_LOG)" = https://demo-crm-hr-api.truto.workers.dev ] && ! grep -q ERROR $WRANGLER_LOG'

setup; export FAKE_MODE=always CLOUDFLARE_ACCOUNT_ID=abc123acct
out=$(bash "$SCRIPT" deploy 2>&1); rc=$?
notes=$(grep -E "^::(warning|error)" <<<"$out")
check "always failing: exit 1 behind tee" '[ $rc = 1 ]'
check "always failing: 3 tries, 2 warnings, 1 error" '[ "$(cat $FAKE_COUNT)" = 3 ] && [ "$(grep -c "^::warning" <<<"$out")" = 2 ] && [ "$(grep -c "^::error" <<<"$out")" = 1 ]'
check "error is one encoded line with %25 and %0A" 'grep "^::error" <<<"$out" | grep -q "100%25 broken" && grep "^::error" <<<"$out" | grep -q "%0A"'
check "the note keeps the failed call, with the account id hidden" 'grep -q "/accounts/\*\*\*/workers/scripts/x" <<<"$notes" && ! grep -q abc123acct <<<"$notes"'
check "the note names the command" 'grep -q "title=wrangler deploy failed" <<<"$notes"'
check "the workflow step stops on it (bash -e)" '! bash -e -c "bash \"$SCRIPT\" deploy >/dev/null 2>&1; echo reached" | grep -q reached'

setup; export FAKE_MODE=leak DEMO_API_KEY='k%ey-s3cr3t-Value' CLOUDFLARE_API_TOKEN='tok-abc123-secret' WRANGLER_STDIN_VAR=DEMO_API_KEY
out=$(bash "$SCRIPT" secret put DEMO_API_KEY 2>&1); rc=$?
notes=$(grep -E "^::(warning|error)" <<<"$out")
check "key piped in on every try" '[ "$(grep -c "^k%ey-s3cr3t-Value$" $FAKE_STDIN)" = 3 ]'
check "key never on the command line" '! grep -q "s3cr3t" $FAKE_ARGS'
check "notes hold neither the key nor its encoded form" '! grep -q "s3cr3t" <<<"$notes" && ! grep -q "k%25ey" <<<"$notes"'
check "notes hold not the Cloudflare token" '! grep -q "tok-abc123-secret" <<<"$notes"'
check "notes keep the line with *** and say so" 'grep -q "bad value: \*\*\* token=\*\*\*" <<<"$notes" && grep -q "replaced with \*\*\*" <<<"$notes" && grep -q "more detail" <<<"$notes"'
check "the note names secret put" 'grep -q "title=wrangler secret put failed" <<<"$notes"'

echo "failures: $fails"; exit $((fails > 0))
