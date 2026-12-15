@echo off
setlocal
cd /d "%~dp0"
set PYTHONUTF8=1
chcp 65001 >nul
for %%v in (3.13 3.12 3.11 3.10) do (
  py -%%v -c "import venv" >nul 2>nul && (
    py -%%v start.py %*
    goto end
  )
)
python -c "import sys; sys.exit(not (3,10) <= sys.version_info[:2] <= (3,13))" >nul 2>nul && (
  python start.py %*
  goto end
)
echo Python 3.10 - 3.13 was not found.
echo Please install Python 3.13 (64-bit) from the page that opens now, then start this file again.
start "" "https://www.python.org/downloads/latest/python3.13/"
:end
echo.
pause
