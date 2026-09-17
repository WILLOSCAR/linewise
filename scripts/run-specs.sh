#!/bin/bash
# Run every public-interface behavior suite (and the demo), Debug by default.
#
#   ./scripts/run-specs.sh            # Debug
#   ./scripts/run-specs.sh release    # Debug + Release
#
# Sources the SDK pin because the Apple adapter suite compiles SwiftUI, and the
# macOS 27 SDK on Command Line Tools cannot build SwiftUI macros without full
# Xcode. See _sdk_pin.sh.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

# shellcheck source=scripts/_sdk_pin.sh
source "$(dirname "$0")/_sdk_pin.sh"

SUITES=(LineWiseDomainSpec LineWiseApplicationSpec LineWiseAppleAdaptersSpec LineWiseAIAdaptersSpec)
status=0

run_all() {
  local config="$1"
  echo "==> $config"
  for suite in "${SUITES[@]}"; do
    if [ "$config" = "release" ]; then
      swift run -c release "$suite" >/tmp/"$suite"."$config".log 2>&1
    else
      swift run "$suite" >/tmp/"$suite"."$config".log 2>&1
    fi
    if [ $? -eq 0 ]; then
      tail -1 "/tmp/$suite.$config.log"
    else
      echo "FAILED: $suite ($config)"
      grep -E "error:" "/tmp/$suite.$config.log" | head -10
      status=1
    fi
  done
}

run_all debug
if [ "${1:-}" = "release" ]; then
  run_all release
fi

echo "==> demo"
if swift run linewise-demo >/tmp/linewise-demo.log 2>&1; then
  echo "demo ok"
else
  echo "FAILED: demo"
  grep -E "error:" /tmp/linewise-demo.log | head -10
  status=1
fi

exit "$status"
