# Source-only helper: pin SDKROOT to a usable macOS SDK on a Command Line Tools
# installation. The macOS 27 SDK that current CLT ship turns SwiftUI's
# @State/@Binding into macros backed by a SwiftUIMacros plugin which exists ONLY
# in full Xcode; on CLT the plugin is absent, so compiling the SwiftUI surfaces
# fails with "external macro implementation type 'SwiftUIMacros.StateMacro'
# could not be found". The macOS 26.x SDKs still implement them as ordinary
# property wrappers. Under full Xcode (plugin present), or when SDKROOT is
# already exported, this leaves the selection untouched.
#
# Usage: source "$(dirname "$0")/_sdk_pin.sh"
_linewise_pin_sdkroot() {
  if [ -n "${SDKROOT:-}" ]; then
    return 0
  fi
  local dev
  dev=$(xcode-select -p 2>/dev/null || true)
  if [[ "$dev" == */CommandLineTools ]]; then
    local newest
    newest=$(ls -d "$dev"/SDKs/MacOSX26.*.sdk 2>/dev/null | sort -V | tail -1 || true)
    if [ -n "$newest" ]; then
      export SDKROOT="$newest"
    fi
  fi
}

_linewise_pin_sdkroot
