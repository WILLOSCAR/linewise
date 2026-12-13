#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if command -v node >/dev/null; then
  exec node ./serve.mjs --open
fi
print '未找到 Node.js，将直接打开离线文件。'
if [[ -f ./dist/Linewise.html ]]; then
  exec open ./dist/Linewise.html
fi
exec open ./Linewise.html
