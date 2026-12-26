# BlueSky Radar

[English](README.md) | **简体中文**

在浏览器里使用的空中交通雷达和仿真器，基于代尔夫特理工大学（TU Delft）的开源仿真器 [BlueSky](https://github.com/TUDelft-CNS-ATM/bluesky) 1.1.1。这是独立项目，与 TU Delft 无关。

> 只供学习和仿真，不能用于真实飞行或空管。

![实时仿真：一架真实的波音 777 按指令转弯并下降，地图上显示风向杆](docs/screenshots/zh/live-simulation.jpg)

*实时仿真：一架真实的波音 777 收到指令后转弯并下降。卡片里显示它偏离真实位置多远，以及遇到的风。*

## 功能

- **仿真**：运行 BlueSky 场景，可以暂停、加速，或按航空公司航线生成沿航路飞行的航班。
- **实时仿真**：真实飞机进入仿真。没改过的跟随实时数据，下过指令的由 BlueSky 按指令飞。
- **真实航班**：查看此刻正在飞的飞机。
- **真实风**：使用 Open-Meteo 预报风，实时仿真中再用飞机回传的风修正。
- **航路**：在地图上显示航路，支持导入 GeoJSON、CSV 和 X-Plane `awy.dat`。
- **3D 空域**：真实地形，空域按上下限画成立体块，飞机、航迹和风在各自的高度上。点空域可看剖面和里面的飞机，也可以自己画空域。
- **贴近机型的飞机**：图标按各机型的真实尺寸、机翼和发动机布局生成。在 3D 里是立体模型，会随转弯压坡度、随升降俯仰。
- **多条航迹**：按住 Shift 或 ⌘ 点击飞机，或按住 Shift 拖动框选，最多同时显示 12 架的航迹。
- **编辑航路**：在仿真或实时仿真里选中一架飞机，点 **编辑航路**。拖动圆点移动航路点，拖动线插入，点地图或输入代码加点，右键删除，也可以给每个点设高度。保存后飞机按新航路飞行。
- **测距**：点 **测距**（或按 M），再依次点两架飞机，连线上显示距离、真方位、高度差、航迹夹角，以及按当前速度和航迹推算的最近时间和距离。也可以点机场或地图上的点。
- **自定义标牌**：在 **图层 → 自定义标牌** 里选择显示的内容和所在行，例如起降机场、ASSR 编码、高度和速度。
- **可拖动的详情卡**：按住标题栏拖动，双击标题栏回到原位。
- **标准高度**：过渡高度以上显示 FL350，以下按当地 QNH 显示 A090。
- **中英文界面**：默认跟随浏览器语言，点地图右侧的 **EN** / **中文** 按钮切换。

## 运行截图

**仿真**：BlueSky 场景，显示所选航班沿航路的路线和冲突预警

![仿真模式](docs/screenshots/zh/simulation.jpg)

**真实航班**：真实的空中交通，显示所选航班飞过的航迹、高度和速度

![真实航班模式](docs/screenshots/zh/live-flights.jpg)

**3D 空域**：地形、立体空域和各自高度上的飞机

![3D 空域视图](docs/screenshots/zh/airspace-3d.jpg)

## 让 AI 帮你安装

把下面这段话发给能在你电脑上运行命令的 AI 编程助手，例如 Claude Code、Codex 或 Cursor：

```text
请在我的电脑上下载、安装并运行这个项目：https://github.com/Saspai/BlueSky-Radar
把它克隆到一个新文件夹，阅读里面的 AGENTS.md，按其中的步骤操作。
如果要在项目文件夹以外安装东西（例如 Python），请先问我。
运行成功后，告诉我要打开的网址，以及怎样停止和重新启动。
```

给 AI 看的具体步骤在 [AGENTS.md](AGENTS.md)。

## 自己安装

需要 64 位的 Mac、Windows 或 Linux 电脑，能上网，约 1 GB 空间，以及 [Python](https://www.python.org/downloads/) 3.10、3.11、3.12 或 3.13。更新的版本暂时不能用。

1. 下载：在本页点 **Code → Download ZIP** 并完整解压，或者运行

   ```bash
   git clone https://github.com/Saspai/BlueSky-Radar.git
   ```

2. 在项目文件夹里启动：

   | 系统 | 启动方式 |
   | --- | --- |
   | Mac | 在终端运行 `bash start-mac.command` |
   | Windows | 双击 `start-windows.bat` |
   | Linux | 在终端运行 `bash start-mac.command`（Ubuntu 上可能要先装 `python3-venv`） |

3. 第一次启动会把所需组件（约 200 MB）装进项目文件夹里的 `.venv`，然后浏览器会打开 <http://localhost:8642>。

关闭终端窗口就会停止程序。卸载时删掉整个项目文件夹即可。

可选参数，加在启动命令后面：`--port 8700`、`--no-browser`、`--scenario none`、`--install-only`。

目前只在 Apple 芯片的 Mac 上实际运行过，Windows、Linux 和 Intel Mac 尚未测试。

## 在 NAS 上运行

适合装有 Docker 的 NAS 或家用服务器，例如群晖 Container Manager。装好后，家里的所有设备都能打开。

1. 把项目文件夹复制到 NAS。
2. 在 `compose.yaml` 里，把 `RADAR_ALLOW` 改成你会在浏览器里输入的地址，带端口，例如 `192.168.1.10:8642`。其他地址会被拒绝。
3. 在 Container Manager 里用这个文件夹新建项目，或运行 `docker compose up -d --build`。第一次构建会下载约 200 MB。

所有人打开的是同一个仿真，而且没有密码。请只在家庭网络里使用，不要把端口开放到互联网。

## 遇到问题

- **提示 `Port 8642 is in use`**：程序多半已经在运行，直接打开 <http://localhost:8642>。如果不是，用 `--port` 换一个端口。
- **安装失败**：多半是网络原因，重新启动会再试一次。
- **想彻底重装**：删掉 `.venv` 再启动。

## 需要知道的

- BlueSky 自己的命令回复和场景名称在两种语言下都是英文。
- 美国航路来自 FAA（2026 年 10 月），其他地区的航路是 2013 年的，航空公司航线是 2014 年的。
- 空域由志愿者维护，可能不完整：例如中国约 150 个，韩国和台湾没有数据。第一次看某个国家时会下载，之后 30 天内用本地的。以离地高度标注的上下限在 3D 里是近似的。
- 自己画的空域只保存在浏览器里，不影响飞机飞行。
- A 高度用附近低空飞机设定的 QNH 修正，自动的过渡高度是各地区的常用值，可以手动改。仿真里生成的飞机没有 ASSR 编码。
- 实时数据来自志愿者的接收机，欧洲和美国最全。起降机场按航班号查询，可能有误。
- 服务只接受本机访问，除非按上面的方法在 NAS 上运行。它会向下面的网站请求地图、地形、空域、航班和天气，这些网站会看到你所看的区域。

## 目录

| 路径 | 内容 |
| --- | --- |
| `start.py` | 安装组件并启动服务 |
| `app/server.py` | 运行 BlueSky，提供网页和接口 |
| `app/twin.py`、`app/live.py` | 实时仿真和实时航班数据 |
| `app/callsigns.py` | 按航班号查起降机场 |
| `app/wind.py` | 风场 |
| `app/airways.py`、`app/routes.py` | 航路和航线 |
| `app/airspace.py` | 空域数据；单独运行可重建 `app/data/airspace_index.json` |
| `app/update_navdata.py` | 重新下载 FAA 航路和 OpenFlights 航线 |
| `app/web/` | 网页界面，中英文文字在 `i18n.js`，3D 空域在 `space3d.js`，飞机外形在 `planes.js`，高度和标牌在 `tags.js`，测距计算在 `ruler.js` |
| `data/scenario/` | BlueSky 自带的场景 |
| `Dockerfile`、`compose.yaml` | 在 NAS 上运行 |
| `docs/screenshots/` | 本页的截图 |

## 数据和软件来源

| 来源 | 用途和许可 |
| --- | --- |
| [BlueSky](https://github.com/TUDelft-CNS-ATM/bluesky) | 仿真核心和场景，MIT，见 `LICENSE-BlueSky.txt` |
| [MapLibre GL JS](https://maplibre.org) | 地图组件，见 `app/web/vendor/LICENSE.txt` |
| [OpenFlights](https://openflights.org/data.php) | `app/data/airline_routes.json` 由其数据整理而成，[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| FAA | 美国航路 |
| OpenFreeMap、OpenMapTiles、OpenStreetMap 贡献者、Esri | 底图 |
| [openAIP](https://www.openaip.net) | 空域，以及由其整理的 `app/data/airspace_index.json`，[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)，仅限非商业使用 |
| [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) | 3D 地形，[各数据来源和署名](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| [adsb.fi](https://adsb.fi)、adsb.lol、OpenSky Network、adsbdb.com | 实时航班；adsb.fi 仅限个人非商业使用 |
| [VRS standing-data](https://github.com/vradarserver/standing-data) | 航班号对应的起降机场，CC0 |
| [Open-Meteo](https://open-meteo.com) | 风，CC BY 4.0；免费接口仅限非商业使用 |

## 许可

本项目自己的代码使用 [MIT 许可](LICENSE)。上表中的第三方软件和数据遵循各自的许可；其中的空域数据、实时航班和风数据接口仅限非商业使用。
