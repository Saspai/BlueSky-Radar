#!/bin/bash
# Mac and Linux: finds a suitable Python and starts BlueSky Radar
cd "$(dirname "$0")" || exit 1
for p in python3.13 python3.12 python3.11 python3.10 \
         /Library/Frameworks/Python.framework/Versions/3.1[0-3]/bin/python3 \
         /opt/homebrew/bin/python3.1[0-3] /usr/local/bin/python3.1[0-3] python3; do
  if command -v "$p" >/dev/null 2>&1 &&
     "$p" -c 'import sys, venv, ensurepip; sys.exit(not (3,10) <= sys.version_info[:2] <= (3,13))' >/dev/null 2>&1; then
    exec "$p" start.py "$@"
  fi
done
echo "没有找到 Python 3.10 到 3.13。 Python 3.10 to 3.13 was not found."
echo "请安装 Python 3.13 后重新启动。 Please install Python 3.13, then start again:"
echo "https://www.python.org/downloads/latest/python3.13/"
command -v open >/dev/null 2>&1 && open "https://www.python.org/downloads/latest/python3.13/"
exit 1
