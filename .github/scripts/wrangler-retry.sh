#!/usr/bin/env bash
# Runs `npx wrangler@$WRANGLER_VERSION <args>` and tries again when it fails,
# for errors on Cloudflare's side that pass by themselves (a deploy of the same
# code is safe to repeat). Used by .github/workflows/deploy-demo-crm-hr.yml.
#
# Environment:
#   WRANGLER_VERSION      the wrangler version to run (required)
#   WRANGLER_LOG          the file that gets each try's output, overwritten on
#                         each try (default: $RUNNER_TEMP/wrangler.log)
#   WRANGLER_STDIN_VAR    the name of a variable whose value is piped to wrangler
#                         on each try (for `secret put`); the value never goes
#                         on a command line
#   WRANGLER_ATTEMPTS     how many tries (default 3)
#   WRANGLER_RETRY_DELAY  seconds before the second try; doubles after (default 30)
#
# When a try fails, wrangler's error lines go into a GitHub annotation (a warning,
# or an error after the last try), which anyone can read on a public repository.
# Lines that hold a secret value are left out of it first.
set -uo pipefail

: "${WRANGLER_VERSION:?WRANGLER_VERSION is not set}"
log="${WRANGLER_LOG:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/wrangler.log}"
attempts="${WRANGLER_ATTEMPTS:-3}"
delay="${WRANGLER_RETRY_DELAY:-30}"
stdin_var="${WRANGLER_STDIN_VAR:-}"

run_wrangler() {
  if [ -n "$stdin_var" ]; then
    printf '%s' "${!stdin_var}" | npx --yes "wrangler@${WRANGLER_VERSION}" "$@"
  else
    npx --yes "wrangler@${WRANGLER_VERSION}" "$@" < /dev/null
  fi
}

# Prints wrangler's error lines from the log, without colour codes and without
# any line that holds a secret value.
error_lines() {
  local secrets=() name line found=0
  for name in "$stdin_var" CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID DEMO_API_KEY; do
    [ -n "$name" ] && [ -n "${!name:-}" ] && secrets+=("${!name}")
  done
  local text
  text=$(sed -e 's/\x1b\[[0-9;]*[A-Za-z]//g' -e 's/\r$//' "$log" 2>/dev/null)
  local picked
  picked=$(printf '%s\n' "$text" | grep -E -A4 '\[ERROR\]|^npm (ERR|error)' | grep -v '^--$' | head -n 12)
  [ -z "$picked" ] && picked=$(printf '%s\n' "$text" | grep -v '^[[:space:]]*$' | tail -n 5)
  while IFS= read -r line; do
    local secret keep=1
    for secret in "${secrets[@]+"${secrets[@]}"}"; do
      if [[ "$line" == *"$secret"* ]]; then keep=0; found=1; break; fi
    done
    [ "$keep" = 1 ] && printf '%s\n' "$line"
  done <<< "$picked"
  [ "$found" = 1 ] && echo "(a line that held a secret value was left out)"
  return 0
}

# Encodes a message for a GitHub workflow command: % first, then CR and LF.
encode() {
  local s="$1"
  s="${s//'%'/'%25'}"
  s="${s//$'\r'/'%0D'}"
  s="${s//$'\n'/'%0A'}"
  printf '%s' "$s"
}

for ((attempt = 1; attempt <= attempts; attempt++)); do
  # Each try overwrites the log, so a reader of the log sees the try that passed.
  if run_wrangler "$@" 2>&1 | tee "$log"; then
    exit 0
  fi
  message="wrangler $1 failed (try $attempt of $attempts):"$'\n'"$(error_lines)"
  if [ "$attempt" -lt "$attempts" ]; then
    echo "::warning title=wrangler $1 failed::$(encode "$message")"
    sleep "$delay"
    delay=$((delay * 2))
  else
    echo "::error title=wrangler $1 failed::$(encode "$message")"
  fi
done
exit 1
