// Chinese and English. The code holds the Chinese text; this file holds the
// English for it, and the Chinese for the few messages the server sends in English.
// {0} is a value; {0|flight|flights} picks a word by that value.

const EN = {
  // top bar, tools and page
  '数据来源': 'Data source', '仿真': 'Simulation', '实时仿真': 'Live sim', '真实航班': 'Live flights',
  '真实飞机进入仿真，改动过的按指令飞行': 'Real aircraft enter the simulation; those you change fly as instructed',
  '搜索航班、机场、航路、航路点': 'Search flights, airports, airways, waypoints', '搜索航班、机场或航路点': 'Search flights, airports or waypoints',
  '架': 'aircraft', '详情': 'Details', '地图工具': 'Map tools', '地图与图层': 'Map and layers', '图层': 'Layers',
  '筛选航班': 'Filter flights', '筛选': 'Filter', '航班列表': 'Flight list', '航班': 'Flights', '冲突告警': 'Conflict alerts', '冲突': 'Conflicts',
  'BlueSky 命令': 'BlueSky commands', '命令': 'Command', '放大': 'Zoom in', '缩小': 'Zoom out', '显示全部航班': 'Show all flights', '全览': 'Fit all',
  '正在连接…': 'Connecting…', '暂停': 'Pause', '继续': 'Resume', '未连接': 'Not connected', '仿真速度': 'Simulation speed',
  '只仿真当前画面范围内的真实飞机，最大半径 250 海里': 'Simulate only the real aircraft in this view, up to a radius of 250 nm',
  '以画面为范围': 'Use this view', '加载其他场景': 'Load another scenario', '场景': 'Scenario', '切换到英文': 'Switch to Chinese',
  '连接已断开，正在重连': 'Disconnected, reconnecting', '实际 {0}×': 'actual {0}×', '已暂停': 'Paused', '等待航班': 'Waiting for flights', '选择场景': 'Choose scenario',
  ' 起间隔丢失': ' {0|loss|losses} of separation', ' 起冲突预警': ' conflict {0|warning|warnings}',
  '关闭': 'Close', '操作失败：{0}': 'That did not work: {0}',

  // map and layers
  '深色': 'Dark', '浅色': 'Light', '地形街道': 'Streets', '卫星影像': 'Satellite', '底图': 'Base map',
  '底图加载失败（需要联网），航班仍会正常显示': 'The base map could not be loaded (it needs the internet). Flights are still shown.',
  '飞机颜色': 'Aircraft colour', '按高度': 'By altitude', '统一黄色': 'All yellow', '地面': 'Ground',
  '实时航迹': 'Live trails', '实时航迹（仿真时间）': 'Live trails (simulation time)', '不显示': 'Off',
  '2 分': '2 min', '5 分': '5 min', '15 分': '15 min', '30 分': '30 min',
  '航班标签': 'Flight labels', '机场': 'Airports', '航路点（放大后显示）': 'Waypoints (when zoomed in)', '航路': 'Airways',
  '全部': 'All', '高空': 'Upper', '低空': 'Lower', '仅导入': 'Imported', '1 分钟预测线': '1-minute prediction line', '场景区域': 'Scenario areas',
  '真实风影响飞行': 'Real wind affects flights', '关闭时按无风计算': 'When off, flights are calculated without wind', '正在获取…': 'Loading…',
  '预报：': 'Forecast: ', '，并用 {0} 架飞机的实测风修正': ', corrected with wind reported by {0} aircraft',
  '在地图上显示风（飞行高度层）': 'Show wind on the map (flight level)',
  '导入航路文件': 'Import an airway file', '选择文件…': 'Choose file…', '移除': 'Remove',
  '支持 GeoJSON、CSV（列：airway, seq, fix, lat, lon）和 X-Plane awy.dat（640 格式），也可以直接拖到地图上。':
    'GeoJSON, CSV (columns: airway, seq, fix, lat, lon) or X-Plane awy.dat (version 640). You can also drop the file on the map.',
  '{0} 个航段': '{0} {0|segment|segments}', 'FAA 美国航路': 'FAA US airways',
  '航路数据加载失败：{0}': 'Airway data could not be loaded: {0}',
  '已导入 {0} 条航路、{1} 个航段': 'Imported {0} {0|airway|airways} with {1} {1|segment|segments}', '，跳过 {0} 行无效数据': ', skipped {0} invalid {0|row|rows}',
  'CSV 缺少必要的列：airway、fix、lat、lon': 'The CSV lacks required columns: airway, fix, lat, lon', 'GeoJSON 内容无法解析': 'The GeoJSON could not be read',
  '文件里没有找到可用的航段': 'No usable airway segments were found in the file', '坐标超出范围，请确认使用的是 WGS84 经纬度': 'Coordinates are out of range. Check that they are WGS84 latitude and longitude.',
  '航路{0}': 'Airway {0}',

  // airway card
  '导入的航路': 'Imported airway', '航路（单条）': 'Airway', '高度范围': 'Altitude range', '总长': 'Total length', '{0} 海里': '{0} nm', '查看全程': 'Full route',
  '{0} 沿此飞行': 'Send {0} along it', '航路点（{0}）': 'Waypoints ({0})', '未命名': 'Unnamed',

  // search, filters and flight list
  '没有找到“{0}”': 'Nothing found for “{0}”', '航班（单个）': 'Flight', '机场（单个）': 'Airport',
  '全部阶段': 'All phases', '爬升中': 'Climbing', '平飞': 'Level', '下降中': 'Descending', '有冲突': 'In conflict', '自定义飞行': 'Custom flight',
  '高度（飞行高度层，百英尺）': 'Altitude (flight level, hundreds of ft)', '最低高度': 'Lowest altitude', '最高高度': 'Highest altitude', '至': 'to',
  '地速（节）': 'Ground speed (kt)', '最低地速': 'Lowest ground speed', '最高地速': 'Highest ground speed',
  '航班号开头': 'Callsign starts with', '例如 KL': 'e.g. KL', '起飞或到达机场': 'Departure or arrival airport', '例如 EHAM': 'e.g. EHAM',
  '机型': 'Aircraft type', '全部机型': 'All types', '飞行阶段': 'Flight phase', '清除筛选': 'Clear filters', '航班号': 'Callsign',
  '有目的地的航班自动沿航路飞行': 'Flights with a destination follow airways automatically', '目前 {0} 架在航路上': '{0} aircraft on airways now',
  '在当前地图范围内按真实航线生成航班': 'Create flights on real airline routes in this map area', '生成 {0} 架': 'Create {0}',
  '已自定义 {0} 架': '{0} aircraft customised', '，移除 {0} 架': ', {0} removed', '全部恢复实时数据': 'Return all to live data', '全部飞机已恢复实时数据': 'All aircraft follow live data again',
  '没有符合条件的航班': 'No flights match', '共 {0} 架，显示前 200 架': '{0} aircraft, showing the first 200',

  // conflicts, commands and scenarios
  '冲突检测（5 海里 / 1,000 英尺）': 'Conflict detection (5 nm / 1,000 ft)', '最近距离 {0} 海里': 'Closest distance {0} nm', '间隔丢失': 'Separation lost', '后最接近': 'to closest point',
  '目前没有冲突': 'No conflicts now', '冲突检测已关闭': 'Conflict detection is off',
  '例如：CRE KL123 B738 52 4 90 FL200 280': 'Example: CRE KL123 B738 52 4 90 FL200 280', '输入命令': 'Enter a command', '执行': 'Run',
  '加载场景': 'Load a scenario', '筛选场景': 'Filter scenarios', '没有匹配的场景': 'No scenarios match', '正在加载 {0}': 'Loading {0}',

  // flight card
  '{0}（{1}）': '{0} ({1})', '{0}：{1}': '{0}: {1}', '跟随': 'Follow', '居中': 'Centre', '高度与地速': 'Altitude and ground speed', '高度': 'Altitude', '地速': 'Ground speed',
  '管制指令': 'Instructions', '高度（指令）': 'Altitude', 'FL300 或 A090': 'FL300 or A090', '速度 kt': 'Speed kt', '航向 °': 'Heading °', '目标高度': 'Target altitude', '目标速度': 'Target speed', '目标航向': 'Target heading',
  '目的地（机场或航路点）': 'Destination (airport or waypoint)', '目的地': 'Destination', '沿航路飞行（按钮）': 'Use airways', '直飞目的地': 'Fly direct',
  '恢复航路': 'Resume route', '移除航班': 'Remove flight', '再点一次确认': 'Click again',
  '已飞 {0} 海里': '{0} nm flown', '剩余 {0} 海里': '{0} nm left', ' · 约 {0} 小时 {1} 分': ' · about {0} h {1} min', ' · 约 {0} 分': ' · about {0} min',
  '偏离真实位置 {0} 海里，真实高度 {1}': '{0} nm from its real position, real altitude {1}', '真实飞机已无信号': 'No more signal from the real aircraft', '恢复实时': 'Back to live',
  '跟随实时数据': 'Following live data', '下达任何指令后，改为按指令飞行': 'Give it any instruction to fly it yourself',
  '已与 {0} 丢失安全间隔': 'Lost separation with {0}', '将与 {0} 在 {1} 秒后接近至 {2} 海里': 'Will pass {0} in {1} s at {2} nm',
  '未知': 'Unknown', '未设置起飞地': 'No origin set', '未设置目的地': 'No destination set', '{0} 米': '{0} m', '{0} 公里/时': '{0} km/h',
  '垂直速度': 'Vertical speed', '爬升': 'Climbing', '下降': 'Descending', '航迹': 'Track', '航向 {0}°': 'Heading {0}°', '指示空速': 'Airspeed (IAS)', '马赫 {0}': 'Mach {0}',
  '风': 'Wind', '侧风': 'Crosswind', '顺风 {0} kt': 'Tailwind {0} kt', '逆风 {0} kt': 'Headwind {0} kt', '真空速': 'True airspeed', '地速 {0} kt': 'Ground speed {0} kt',
  '指令高度': 'Cleared altitude', '真实数据': 'Live data', '沿航路飞行': 'On its route', '按航向飞行': 'On a heading',
  '正在积累数据…': 'Collecting data…', '最高 {0} · 最快 {1} kt': 'Max {0} · {1} kt', '近 {0} 分钟': 'Last {0} min', '近 {0} 秒': 'Last {0} s',
  '{0} 已离开仿真': '{0} has left the simulation', '没有找到适合 {0} 的航路：需要先设置目的地，且距离不能太近': 'No airway route for {0}. It needs a destination that is not too close.',
  '{0} 改为直飞目的地': '{0} now flies direct to its destination', '{0} 恢复按航路飞行': '{0} resumes its route', '{0} 已加入航路': '{0} has joined the airway',
  '{0} 已恢复实时数据': '{0} follows live data again', '{0} 已移除，可在“航班”面板恢复': '{0} removed. You can bring it back in the Flights panel.',
  '请输入机场或航路点代码': 'Enter an airport or waypoint code', '请输入数字，例如 280、FL300 或 A090': 'Enter a number, such as 280, FL300 or A090', '已发送：{0}': 'Sent: {0}',

  // several tracks
  '航迹（条）': 'Tracks', '移除 {0}': 'Remove {0}', '全部显示': 'Show all', '清除': 'Clear', '多选': 'Pin', '保留这条航迹，再选其他飞机': 'Keep this track and choose more aircraft',
  '最多同时显示 {0} 架的航迹': 'Up to {0} tracks can be shown at once', '框内有 {0} 架，最多同时显示 {1} 架的航迹': '{0} aircraft in the box. Up to {1} tracks can be shown at once.',
  '按住 Shift 或 ⌘ 点击飞机，可同时显示多条航迹；按住 Shift 拖动可框选。': 'Hold Shift or ⌘ and click aircraft to show several tracks. Drag with Shift to choose all in a box.',

  // route editor
  '编辑航路': 'Edit route', '保存并执行': 'Save and fly', '撤销': 'Undo', '加入航路点，例如 EHAM': 'Add a waypoint, e.g. EHAM', '加入': 'Add', '约 {0} 分（总计）': 'about {0} min',
  '{0} 的高度': 'Altitude at {0}', '还没有航路点': 'No waypoints yet', '至少要有一个航路点': 'The route needs at least one waypoint', '{0} 按新航路飞行': '{0} now flies the new route',
  '拖动圆点可移动，拖动线可插入，点地图可加点，右键点圆点可删除。会自动吸附到附近的航路点，按住 Alt 可取消吸附。高度可不填。':
    'Drag a dot to move it, drag the line to insert a point, click the map to add one, right-click a dot to remove it. Points snap to waypoints nearby; hold Alt to place them freely. Altitudes are optional.',

  // ruler
  '测距': 'Measure', '测量距离、方位和相遇时间（M）': 'Measure distance, bearing and closest approach (M)',
  '测距：点第一架飞机，也可以点机场或地图': 'Measure: click the first aircraft, an airport or the map', '从 {0} 到：点第二架飞机': 'From {0} to: click the second aircraft',
  '海里（单位）': 'nm', '高度差 {0} ft · 夹角 {1}°': 'Altitude {0} ft · tracks {1}°', '正在远离': 'Moving apart', '距离基本不变': 'Distance stays about the same',
  '{0} 分钟内不会相遇': 'No closest point within {0} min', '{0} 后最近：{1} 海里，高差 {2} ft': 'Closest in {0}: {1} nm, {2} ft', '{0} 后最近：{1} 海里': 'Closest in {0}: {1} nm',

  // labels and altitudes
  '自定义标牌…': 'Edit labels…', '标牌与高度': 'Labels and altitude', '简洁': 'Short', '标准': 'Standard', '完整': 'Full', '隐藏': 'Hidden', '第 {0} 行': 'Line {0}',
  '每项内容放在第几行；航班号总在第 1 行': 'Line for each item. The callsign is always on line 1.',
  '地图放大后显示完整标牌，缩小时只显示航班号。没有数据的项目会自动省略；模拟生成的飞机没有 ASSR 编码。': 'Zoom in for full labels; zoomed out, only callsigns are shown. Items without data are left out. Simulated aircraft have no ASSR code.',
  '过渡高度：以上显示 FL350，以下显示 A090': 'Transition altitude: FL350 above it, A090 below', '按地区自动（此处 {0} ft）': 'By region (here {0} ft)',
  'FL 按标准气压 1013 hPa；A 用附近低空飞机设定的 QNH 修正。各地的自动值是常用值，个别机场不同。': 'FL uses the standard pressure of 1013 hPa. A is corrected with the QNH set by low aircraft nearby. The regional values are the usual ones; some airports differ.',
  '高度和升降': 'Altitude and trend', '表速': 'Airspeed (IAS)', '马赫数': 'Mach', '航迹角': 'Track', '升降率（英尺/分）': 'Vertical speed (fpm)',
  '起飞–落地机场': 'Origin–destination', 'ASSR 应答机编码': 'ASSR code (squawk)', '注册号': 'Registration',

  // airport card
  '最长跑道': 'Longest runway', '标高': 'Elevation', '通航城市（{0}）': 'Destinations ({0})', '航线数据：OpenFlights（2014 年，ODbL），仅供仿真': 'Routes: OpenFlights (2014, ODbL), for simulation only',
  '、': ', ', '起飞': 'Depart', '{0} 已从 {1} 起飞，前往 {2}': '{0} has departed {1} for {2}', '已按真实航线生成 {0} 架航班': 'Created {0} {0|flight|flights} on real airline routes',
  '当前地图范围内没有航线数据': 'No airline routes in this map area', '暂无航班': 'No flights', '到达': 'Arrivals', '出发': 'Departures', '约 {0} 分': 'about {0} min',

  // live simulation and live flights
  '跟随真实数据': 'Following live data from', '尚未自定义任何飞机': 'No aircraft customised yet', '此范围内没有收到飞机': 'No aircraft received in this area',
  '正在获取真实飞机…': 'Getting real aircraft…', '数据中断，正在重试': 'Data interrupted, retrying', '范围最大为 250 海里，已取画面中心': 'The area is limited to 250 nm around the centre of the view',
  '真实飞机正在进入仿真': 'Real aircraft are entering the simulation', '仿真范围已更新': 'Simulation area updated',
  '离开会丢失 {0} 架飞机的自定义飞行，再点一次“仿真”确认': 'Leaving discards the custom flights of {0} aircraft. Click Simulation again to confirm.',
  '{0} 的信号已丢失': 'Signal of {0} lost', '数据：': 'Data: ', '每分钟更新，放大后更快': 'Updated every minute; zoom in for faster updates', '每 {0} 秒更新': 'Updated every {0} s',
  '机型未知': 'Unknown type', '正在查询航线…': 'Looking up the route…', '起降机场未知': 'Origin and destination unknown',
  '历史航迹：adsb.lol · 起降机场按航班号推断（adsbdb.com），可能有误': 'Past track: adsb.lol · Origin and destination are looked up by callsign (adsbdb.com) and can be wrong',
  '距起飞地 {0} 海里': '{0} nm from origin', '劫机': 'hijacking', '通信失效': 'radio failure', '紧急情况': 'emergency', '应答机编码 {0}：{1}': 'Squawk {0}: {1}',
  '设定高度 {0}': 'Selected {0}', '应答机': 'Squawk', '{0} 秒前收到': 'Received {0} s ago',

  // messages from the server
  '实时数据源暂时无法访问，稍后会自动重试': 'The live data sources cannot be reached now. Trying again automatically.',
  '大范围数据暂不可用（每天有次数限制），请放大地图查看': 'Data for large areas is not available now (it has a daily limit). Zoom in to see flights.',
  '实时仿真与真实时间同步，不能暂停或改变速度': 'Live simulation runs in real time and cannot be paused or sped up',
  '实时数据无法读取，正在重试': 'Live data could not be read, retrying', '部分实时数据无法处理': 'Some live data could not be processed',
  '风数据暂时无法获取，稍后自动重试': 'Wind data is not available now. Trying again automatically.',

  // airspaces and 3D
  '空域与 3D': 'Airspace and 3D',
  '空域': 'Airspace',
  '切换 3D 视图': 'Switch the 3D view',
  '塔台管制区': 'Control zones (tower)',
  '进近、终端区': 'Terminal areas (approach)',
  '区域管制区': 'Control areas (en route)',
  '禁区、限制区、危险区': 'Prohibited, restricted, danger',
  '其他（跳伞、滑翔、无线电区等）': 'Other (parachuting, gliding, radio zones…)',
  '飞行情报区': 'Flight information regions',
  '自建空域': 'Your airspaces',
  '管制地带': 'Control zone',
  '终端管制区': 'Terminal control area',
  '管制区': 'Control area',
  '区域管制扇区': 'Area control sector',
  '机场交通地带': 'Aerodrome traffic zone',
  '军用机场交通地带': 'Military aerodrome traffic zone',
  '禁区': 'Prohibited area',
  '限制区': 'Restricted area',
  '危险区': 'Danger area',
  '临时隔离区': 'Temporary segregated area',
  '临时保留区': 'Temporary reserved area',
  '军事训练区': 'Military training area',
  '警告区': 'Warning area',
  '警戒区': 'Alert area',
  '无线电强制区': 'Radio mandatory zone',
  '应答机强制区': 'Transponder mandatory zone',
  '滑翔区': 'Gliding sector',
  '航空运动区': 'Aerial sports area',
  '飞行情报服务扇区': 'Flight information sector',
  '飞越限制区': 'Overflight restriction',
  '未设上限': 'Unlimited',
  '放大地图后显示空域': 'Zoom in to see airspaces',
  '正在下载 {0} 的空域数据…': 'Downloading airspace data for {0}…',
  '{0} 的空域数据下载失败，稍后重试': 'Airspace data for {0} could not be downloaded, retrying later',
  '这里有 {0} 个空域，显示最大的 {1} 个': '{0} airspaces here, showing the {1} largest',
  '空域数据暂时无法读取': 'Airspace data could not be read',
  '{0} 类': 'Class {0}',
  '未命名空域': 'Unnamed airspace',
  '下限': 'Floor',
  '上限': 'Ceiling',
  '约 {0} 米': 'about {0} m',
  '查看全貌': 'Show whole area',
  '3D 查看': 'View in 3D',
  '删除': 'Delete',
  '此处的空域剖面': 'Airspaces here, from the side',
  '空域数据：openAIP（CC BY-NC 4.0），不可用于真实飞行': 'Airspace data: openAIP (CC BY-NC 4.0). Not for real flight.',
  '空域内的飞机（{0}）': 'Aircraft inside ({0})',
  '目前没有飞机': 'No aircraft now',
  '所在空域': 'Inside airspace',
  '不在已显示的空域内': 'None of those shown',
  '另有 {0} 个': 'and {0} more',
  '已删除自建空域': 'Airspace deleted',
  '至少要在地图上点 3 个点': 'Click at least 3 points on the map',
  '请检查上下限，例如 3000、FL195 或 900m，上限要高于下限': 'Check the limits, for example 3000, FL195 or 900m. The ceiling must be above the floor.',
  '已建立空域“{0}”': 'Airspace “{0}” created',
  '显示 {0} 个空域，点击可看详情': '{0} {0|airspace|airspaces} shown, click one for details',
  '视图': 'View',
  '平面': 'Flat',
  '高度放大（地形、空域、飞机一起放大）': 'Height exaggeration (terrain, airspaces and aircraft)',
  '视角': 'Camera',
  '俯瞰': 'High',
  '斜看': 'Slanted',
  '侧看': 'Low',
  '左转': 'Turn left',
  '右转': 'Turn right',
  '朝北': 'North up',
  '按住鼠标右键拖动，可自由旋转和倾斜；触屏用两指。': 'Drag with the right mouse button to turn and tilt. Use two fingers on a touch screen.',
  '显示空域': 'Show airspaces',
  '只看这个高度范围内的空域（飞行高度层）': 'Only airspaces between these flight levels',
  '新建空域：在地图上依次点出边界（已点 {0} 个）': 'New airspace: click its corners on the map ({0} so far)',
  '名称': 'Name',
  '下限 0': 'Floor 0',
  '上限 FL195': 'Ceiling FL195',
  '可写 3000（英尺）、FL195 或 900m': 'Use 3000 (feet), FL195 or 900m',
  '完成': 'Done',
  '撤销一点': 'Undo point',
  '取消': 'Cancel',
  '新建空域…': 'New airspace…',
  '空域数据：': 'Airspace data: ',
  '（CC BY-NC 4.0，社区维护，可能不完整）。不可用于真实飞行。': ' (CC BY-NC 4.0, kept by volunteers, may be incomplete). Not for real flight.',

  // aircraft types
  '空客 A380': 'Airbus A380', '空客 A340': 'Airbus A340', '空客 A330': 'Airbus A330', '空客 A350': 'Airbus A350', '空客 A300': 'Airbus A300', '空客 A310': 'Airbus A310',
  '空客 A320 系列': 'Airbus A320 family', '空客小型客机': 'Small Airbus airliner', '波音 747': 'Boeing 747', '波音 777': 'Boeing 777', '波音 787': 'Boeing 787', '波音 767': 'Boeing 767',
  '波音 757': 'Boeing 757', '波音 737': 'Boeing 737', '波音 727': 'Boeing 727', '波音 717': 'Boeing 717', '麦道 MD-11 / DC-10': 'MD-11 / DC-10',
  '麦道 MD-80 / 90': 'MD-80 / 90', '麦道 DC-9': 'DC-9', '福克 100': 'Fokker 100', '福克 70': 'Fokker 70', '福克 F28': 'Fokker F28', '福克 50': 'Fokker 50',
  '萨博 340': 'Saab 340', '道尼尔 228': 'Dornier 228', '支线喷气机': 'Regional jet', '巴航工业 E 系列': 'Embraer E-Jet', '公务机': 'Business jet', '塞斯纳轻型飞机': 'Cessna light aircraft',
  '直升机': 'Helicopter', '无人机': 'Drone',

  // airlines
  '法国航空': 'Air France', '芬兰航空': 'Finnair', '意大利航空': 'Alitalia', '英国航空': 'British Airways', '中国国际航空': 'Air China', '中华航空': 'China Airlines', '国泰航空': 'Cathay Pacific',
  '塞浦路斯航空': 'Cyprus Airways', '中国南方航空': 'China Southern', '达美航空': 'Delta Air Lines', '阿联酋航空': 'Emirates', '南非快运': 'South African Express', '易捷航空': 'easyJet', '瑞安航空': 'Ryanair',
  '泛航航空': 'Transavia', '伊比利亚航空': 'Iberia', '伊朗航空': 'Iran Air', '日本航空': 'Japan Airlines', '塞尔维亚航空': 'Air Serbia', '大韩航空': 'Korean Air', '荷兰皇家航空': 'KLM',
  '荷航城市短途': 'KLM Cityhopper', '马耳他航空': 'Air Malta', '科威特航空': 'Kuwait Airways', '汉莎航空': 'Lufthansa', '波兰航空': 'LOT Polish Airlines', '瑞士国际航空': 'Swiss', '以色列航空': 'El Al',
  '埃及航空': 'EgyptAir', '中国东方航空': 'China Eastern', '全日空': 'All Nippon Airways', '奥林匹克航空': 'Olympic Air', '捷克航空': 'Czech Airlines', '奥地利航空': 'Austrian Airlines',
  '乌克兰国际航空': 'Ukraine International Airlines', '卡塔尔航空': 'Qatar Airways', '巴西里约格朗德航空': 'Varig', '皇家约旦航空': 'Royal Jordanian', '南非航空': 'South African Airways',
  '北欧航空': 'SAS', '布鲁塞尔航空': 'Brussels Airlines', '新加坡航空': 'Singapore Airlines', '俄罗斯航空': 'Aeroflot', '泰国国际航空': 'Thai Airways', '土耳其航空': 'Turkish Airlines',
  '葡萄牙航空': 'TAP Air Portugal', '突尼斯航空': 'Tunisair', '美国联合航空': 'United Airlines',
};

const ZH = {
  'simulation is not responding': '仿真没有响应', 'no such airline route': '没有这条航线', 'no usable airway legs': '没有可用的航段', 'coordinate out of range': '坐标超出范围',
  'no such flight': '找不到这架飞机', 'unknown mode': '未知的模式', 'real time': '实时仿真与真实时间同步', 'unsupported speed': '不支持这个速度', 'unknown scenario': '找不到这个场景',
  'unknown action': '未知的操作', 'bad area': '范围无效', 'bad request': '请求无效', 'forbidden': '请求被拒绝', 'not found': '找不到', 'file too large': '文件太大',
  'Failed to fetch': '无法连接到程序', 'Load failed': '无法连接到程序',
};

const saved = localStorage.getItem('radar-lang');
export const lang = saved === 'zh' || saved === 'en' ? saved : (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
export function setLang(l) { localStorage.setItem('radar-lang', l); location.reload(); }

const words = lang === 'en' ? EN : ZH;
export function T(text, ...args) {
  // A note in brackets at the end tells apart words that differ in English only
  let s = words[text] ?? (lang === 'zh' ? String(text).replace(/（(?:单个|单条|按钮|条|指令|单位|总计)）$/, '') : text);
  return String(s).replace(/\{(\d)(?:\|([^|}]*)\|([^}]*))?\}/g, (m, i, one, many) => one === undefined ? args[i] ?? m : String(args[i]) === '1' ? one : many);
}
// Errors from the server can start with their Python class
export const reason = text => T(String(text).replace(/^\w*Error: /, ''));

// The text in index.html
document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
if (lang === 'en') {
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    if (n.nodeType === 3) { const t = n.data.trim(); if (EN[t]) n.data = n.data.replace(t, EN[t]); }
    else for (const a of ['title', 'aria-label', 'placeholder']) if (EN[n.getAttribute(a)]) n.setAttribute(a, EN[n.getAttribute(a)]);
  }
}
document.body.style.visibility = '';
