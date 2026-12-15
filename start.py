"""Installs what BlueSky Radar needs (first time only) and starts it.

    python start.py                 install if needed, start, open the browser
    python start.py --install-only  install and stop

Other arguments go to app/server.py: --no-browser, --port N, --scenario NAME
"""
import hashlib
import os
import subprocess
import sys
import venv
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENV = HERE / '.venv'
PYTHON = ENV / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
DONE = ENV / 'installed.txt'
NEEDS = HERE / 'requirements.txt'


def install():
    # Also noticed: a moved folder, which breaks the environment, and new requirements
    wanted = hashlib.sha256(NEEDS.read_bytes() + str(HERE).encode('utf-8')).hexdigest()
    if PYTHON.exists() and DONE.exists() and DONE.read_text('utf-8') == wanted:
        return
    print('首次启动：正在下载并安装所需组件（约 200 MB），需要几分钟，请不要关闭窗口……\n'
          'First start: installing components (about 200 MB). This takes a few minutes.\n', flush=True)
    venv.create(ENV, with_pip=True, clear=True)
    subprocess.run([PYTHON, '-m', 'pip', 'install', '--disable-pip-version-check', '-r', NEEDS], check=True)
    DONE.write_text(wanted, 'utf-8')
    print('\n安装完成。 Installation complete.', flush=True)


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, 'reconfigure'):
            stream.reconfigure(encoding='utf-8', errors='replace')
    if not (3, 10) <= sys.version_info[:2] <= (3, 13):
        sys.exit('需要 Python 3.10 到 3.13 / Python 3.10 to 3.13 is required. 当前 / Found: ' + sys.version.split()[0])
    try:
        install()
    except (OSError, subprocess.CalledProcessError) as e:
        sys.exit(f'\n安装没有成功 / Installation failed: {e}\n请检查网络后重新启动。 Check the network and start again.')
    args = sys.argv[1:]
    if '--install-only' in args:
        return 0
    env = dict(os.environ, PYTHONUTF8='1')
    # Python from python.org has no certificates on a Mac until a separate step is done
    found = subprocess.run([PYTHON, '-c', 'import certifi; print(certifi.where())'], capture_output=True, text=True, env=env)
    if found.returncode == 0:
        env.setdefault('SSL_CERT_FILE', found.stdout.strip())
    print('正在启动。关闭这个窗口就会停止程序。 Starting. Close this window to stop.', flush=True)
    try:
        return subprocess.run([PYTHON, HERE / 'app' / 'server.py', '--workdir', HERE / 'data', *args], env=env).returncode
    except KeyboardInterrupt:
        return 0


if __name__ == '__main__':
    sys.exit(main())
