# Instructions for AI assistants

How to install, run and check BlueSky Radar on the user's computer. Reply to the user in their own language.

## 1. Get the code

If you are not already in a copy of the project:

```bash
git clone https://github.com/Saspai/BlueSky-Radar.git
cd BlueSky-Radar
```

Without git, download and unpack <https://github.com/Saspai/BlueSky-Radar/archive/refs/heads/main.zip>.

## 2. Find a suitable Python

Python **3.10, 3.11, 3.12 or 3.13**, 64-bit, with `venv`. Python 3.14 and newer do not work, because the pinned packages do not support them. Check the versions that are installed:

- Mac and Linux: `python3.13 --version`, then 3.12, 3.11, 3.10 and `python3 --version`
- Windows: `py -0p`, or `python --version`

If there is none, ask the user before you install one:

- Mac with Homebrew: `brew install python@3.13`
- Windows: `winget install -e --id Python.Python.3.13`
- Ubuntu or Debian: `sudo apt install python3 python3-venv`, if that version is in the range
- Otherwise: <https://www.python.org/downloads/>

Below, `PYTHON` stands for the command that you found, such as `python3.13` or `py -3.13`.

## 3. Install

From the project folder:

```bash
PYTHON start.py --install-only
```

This creates `.venv` in the project folder and downloads about 200 MB. Allow at least 10 minutes before you treat it as stuck. It exits with code 0 when done, and does nothing if everything is already installed. Do not install the packages into the system Python.

## 4. Run

The server runs until it is stopped, so start it as a background or long-running process:

```bash
PYTHON start.py --no-browser
```

Do not use `start-windows.bat` from an automated shell: it waits for a key at the end.

The first start takes longer, because BlueSky builds its navigation cache. It is ready when the output shows `BlueSky Radar: http://localhost:8642/` and this returns 200:

```bash
curl -s -o /dev/null -w "%{http_code}" http://localhost:8642/
```

Then give the user the address <http://localhost:8642>, and open it for them if you can.

## 5. Tell the user

- Address: <http://localhost:8642>
- Stop: Ctrl+C in its terminal, or end the process that you started
- Start again: `bash start-mac.command` on Mac and Linux, `start-windows.bat` on Windows
- Language: the page follows the browser's language; the 中文 / EN button at the right of the map switches it
- Uninstall: delete the project folder
- It is for learning and simulation only, and the live and airspace data are for non-commercial use

## Problems

| Symptom | What to do |
| --- | --- |
| `Port 8642 is in use` | It may already be running: check the address. Otherwise add `--port 8700`. Do not stop processes that you did not start. |
| `Python 3.10 to 3.13 is required` | Use another interpreter, see step 2. |
| `ensurepip is not available` | Install `python3-venv` (Debian, Ubuntu), after asking the user. |
| Download errors | Check the network or proxy, then repeat step 3. |
| Broken environment | Delete `.venv` in the project folder and repeat step 3. |
| No map or live flights | The browser and server need internet access. Simulation works without live data. |

Lines such as `Failed to load BADA performance model` and `RTree could not be loaded` are normal.

## Working on the code

- `start.py` runs `app/server.py --workdir data` with the Python in `.venv`. The server uses the standard library and BlueSky; the page in `app/web/` is plain JavaScript without a build step.
- Changes in `app/web/` only need a page reload. Changes in `app/*.py` need a restart.
- Every text in the page goes through `T()` from `app/web/i18n.js`: write it in Chinese in the code and add the English to the table there. Check both languages.
- In `app/`, import BlueSky submodules only after `bs.init`, not at the top of a module.
- The canvas overlay and the WebGL layer in `app/web/space3d.js` share one projection. Draw anything that has a height through `project(lat, lon, feet)`, and check both the flat and the 3D view.
- Aircraft shapes come from the table in `app/web/planes.js` (ICAO type, dimensions, engine layout). One row gives both the flat icon and the 3D model; the first match wins.
- All altitudes in the code are pressure altitudes in feet. Show them with `at(alt, aircraft)` (FL350 or A090), and read typed ones with `toPressure()`, both based on `app/web/tags.js`.
- There is no automated test suite. Check changes in the running app.
- Keep the server bound to `127.0.0.1` by default. Only the Docker setup listens on the network, and the server still refuses addresses that are not in `RADAR_ALLOW`.
