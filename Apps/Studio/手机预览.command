#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then
  print "手机预览需要安装 Node.js。也可以直接在电脑浏览器打开 Linewise.html。"
  exit 1
fi
print '同一网络可获取演示页面。手机照片和记录只存放在手机上。'
exec node ./serve.mjs --lan
