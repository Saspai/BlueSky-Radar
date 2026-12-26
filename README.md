# BlueSky Radar

**English** | [简体中文](README.zh-CN.md)

An air traffic radar and simulator in your browser, built on [BlueSky](https://github.com/TUDelft-CNS-ATM/bluesky) 1.1.1, the open source air traffic simulator from TU Delft. This is an independent project, not affiliated with TU Delft.

> For learning and simulation only. Never use it for real flight or air traffic control.

![Live simulation: a real Boeing 777 was told to turn and descend, with wind barbs on the map](docs/screenshots/en/live-simulation.jpg)

*Live simulation: a real Boeing 777 that was told to turn and descend. The card shows how far it is from its real position, and the wind it meets.*

## Features

- **Simulation**: run BlueSky scenarios, pause or speed them up, or generate flights that follow airways between real airline city pairs.
- **Live simulation**: real aircraft enter the simulation. They follow live data until you give one an instruction; from then on BlueSky flies it.
- **Live flights**: watch the aircraft that are flying right now.
- **Real wind**: Open-Meteo forecast winds, corrected in live simulation with the wind that aircraft report.
- **Airways**: shown on the map; import your own as GeoJSON, CSV or X-Plane `awy.dat`.
- **3D airspace**: real terrain, airspaces as volumes between their floor and ceiling, and aircraft, trails and wind at their own height. Click an airspace for a side view and the aircraft inside, or draw your own.
- **Aircraft that look like their type**: icons are built from each type's real size, wings and engine layout. In 3D they are solid models that bank in turns and pitch with climbs and descents.
- **Several tracks at once**: click aircraft with Shift or ⌘, or drag a box with Shift, to show the tracks of up to 12 aircraft.
- **Route editing**: select an aircraft in the simulation or live simulation and click **Edit route**. Drag a dot to move a waypoint, drag the line to insert one, click the map or type a name to add one, right-click to remove one, and give any of them an altitude. After saving, the aircraft flies the new route.
- **Measuring**: click **Measure** (or press M) and then two aircraft. The line shows distance, true bearing, altitude difference, the angle between the tracks, and when and how close they will pass at their present speed and track. Airports and points on the map work too.
- **Your own labels**: choose what they show and on which line in **Layers → Edit labels**, such as origin and destination, ASSR code, altitude and speed.
- **Movable flight card**: drag it by its title; double-click the title to put it back.
- **Standard altitudes**: FL350 above the transition altitude, and A090 below it, corrected with the local QNH.
- **English and Chinese**: follows your browser's language; switch with the **中文** / **EN** button at the right of the map.

## Screenshots

**Simulation**: a BlueSky scenario with the selected flight's route along airways and conflict warnings

![Simulation mode](docs/screenshots/en/simulation.jpg)

**Live flights**: real traffic with the flown track, altitude and speed of the selected flight

![Live flights mode](docs/screenshots/en/live-flights.jpg)

**3D airspace**: terrain, airspace volumes and aircraft at their height

![3D airspace view](docs/screenshots/en/airspace-3d.jpg)

## Install with an AI assistant

Paste this into an AI coding assistant that can run commands on your computer, such as Claude Code, Codex or Cursor:

```text
Download, install and run this project on my computer: https://github.com/Saspai/BlueSky-Radar
Clone it into a new folder, read AGENTS.md in it and follow the steps there.
Ask me before you install anything outside the project folder, such as Python.
When it runs, give me the address to open and tell me how to stop and restart it.
```

The exact steps for the assistant are in [AGENTS.md](AGENTS.md).

## Install it yourself

You need a 64-bit Mac, Windows or Linux computer, an internet connection, about 1 GB of disk space and [Python](https://www.python.org/downloads/) 3.10, 3.11, 3.12 or 3.13. Newer versions do not work yet.

1. Download: **Code → Download ZIP** on this page and unpack it completely, or

   ```bash
   git clone https://github.com/Saspai/BlueSky-Radar.git
   ```

2. Start it from the project folder:

   | System | How to start |
   | --- | --- |
   | Mac | `bash start-mac.command` in a terminal |
   | Windows | double-click `start-windows.bat` |
   | Linux | `bash start-mac.command` in a terminal (Ubuntu may need `python3-venv` first) |

3. The first start installs the components (about 200 MB) into `.venv` in the project folder. Then your browser opens <http://localhost:8642>.

Close the terminal window to stop. To uninstall, delete the project folder.

Options, added after the start command: `--port 8700`, `--no-browser`, `--scenario none`, `--install-only`.

So far it has only been run on a Mac with Apple silicon. Windows, Linux and Intel Macs are untested.

## Run it on a NAS

For a NAS or home server with Docker, such as Synology Container Manager. Every device in your home network can then open it.

1. Copy the project folder to the NAS.
2. In `compose.yaml`, set `RADAR_ALLOW` to the addresses you will type in the browser, with the port, such as `192.168.1.10:8642`. Other addresses are refused.
3. Create a project from the folder in Container Manager, or run `docker compose up -d --build`. The first build downloads about 200 MB.

Everyone who opens it shares one simulation, and there is no password. Keep it inside your home network and do not open the port to the internet.

## If something goes wrong

- **`Port 8642 is in use`**: it is probably already running, so open <http://localhost:8642>. Otherwise choose another port with `--port`.
- **Installation failed**: usually the network. Start it again to retry.
- **Start from scratch**: delete `.venv` and start again.

## Good to know

- BlueSky's own command replies and scenario names are in English in both languages.
- US airways are from the FAA (October 2026), airways elsewhere from 2013, and airline routes from 2014.
- Airspaces are kept by volunteers and may be incomplete: China has about 150, South Korea and Taiwan have none. A country is downloaded when you first look at it and then kept for 30 days. Limits given above ground level are approximate in 3D.
- Airspaces you draw are only saved in your browser and do not affect how aircraft fly.
- A altitudes are corrected with the QNH set by low aircraft nearby. The automatic transition altitude is the usual one for each region, and can be changed. Aircraft created in the simulation have no ASSR code.
- Live data comes from volunteers' receivers; coverage is best in Europe and the US. Origins and destinations are looked up by callsign and can be wrong.
- The server only accepts connections from your own computer, unless you run it on a NAS as above. It requests maps, terrain, airspaces, flights and weather from the services below, which can see the area you are looking at.

## Project layout

| Path | Contents |
| --- | --- |
| `start.py` | installs the components and starts the server |
| `app/server.py` | runs BlueSky and serves the page and its API |
| `app/twin.py`, `app/live.py` | live simulation and live flight data |
| `app/callsigns.py` | origin and destination by callsign |
| `app/wind.py` | wind field |
| `app/airways.py`, `app/routes.py` | airways and airline routes |
| `app/airspace.py` | airspace data; run it on its own to rebuild `app/data/airspace_index.json` |
| `app/update_navdata.py` | downloads FAA airways and OpenFlights routes again |
| `app/web/` | web interface; its texts in both languages are in `i18n.js`, the 3D airspaces in `space3d.js`, the aircraft shapes in `planes.js`, altitudes and labels in `tags.js`, the measuring in `ruler.js` |
| `data/scenario/` | scenarios that come with BlueSky |
| `Dockerfile`, `compose.yaml` | for running it on a NAS |
| `docs/screenshots/` | screenshots on this page |

## Data and software

| Source | Use and licence |
| --- | --- |
| [BlueSky](https://github.com/TUDelft-CNS-ATM/bluesky) | simulator and scenarios, MIT, see `LICENSE-BlueSky.txt` |
| [MapLibre GL JS](https://maplibre.org) | map library, see `app/web/vendor/LICENSE.txt` |
| [OpenFlights](https://openflights.org/data.php) | `app/data/airline_routes.json` is derived from its data, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| FAA | US airways |
| OpenFreeMap, OpenMapTiles, OpenStreetMap contributors, Esri | base maps |
| [openAIP](https://www.openaip.net) | airspaces, and `app/data/airspace_index.json` derived from them, [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), non-commercial use only |
| [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) | 3D terrain, [sources and attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| [adsb.fi](https://adsb.fi), adsb.lol, OpenSky Network, adsbdb.com | live flights; adsb.fi is for personal, non-commercial use only |
| [VRS standing-data](https://github.com/vradarserver/standing-data) | origin and destination by callsign, CC0 |
| [Open-Meteo](https://open-meteo.com) | wind, CC BY 4.0; the free API is for non-commercial use only |

## Licence

The code of this project is under the [MIT licence](LICENSE). Third-party software and data keep their own licences, listed above; the airspace data and the live flight and wind services are limited to non-commercial use.
