<div align="center">

# APEX · 手机体感 3D 赛车

**把手机横过来，下一秒就是你的方向盘。**

独自挑战最佳圈速，或和朋友扫同一个码，在电脑上左右分屏竞速。

[开始游戏](#开始游戏) · [游戏特点](#游戏特点) · [开发架构](#开发架构) · [二次开发](#二次开发) · [测试与验证](#测试与验证)

</div>

![鹰林环形赛车场发车直道、维修楼与主看台](docs/images/falkenwald/grid.jpg)

> **电脑负责赛道，手机负责驾驶。** 一台电脑、同一个局域网。单人可用手机或键盘，双人需要两台手机，Android 和 iPhone 可混用。

## 游戏介绍

APEX 在局域网内运行。把手机横过来，**左右转动手机决定方向，左半屏刹车，右半屏加速**。电脑浏览器则负责呈现完整的 3D 赛道、车辆运动和驾驶仪表。

**Falkenwald Ring · 鹰林环形赛车场** 全长 4.32 km，16 个弯，65 m 高差。初夏下午四点，一场阵雨刚过。驶出维修区旁的直道，经过山脊、林间连续弯和谷底村庄。雨水逐渐蒸发，行车线先恢复抓地力。

单人练习按三个赛段计时。依次通过四个检查点并正向冲线后结算圈速。越界圈保留记录，不更新个人最佳。浏览器在本地保存最佳成绩、各赛段最佳和沿途时间差。回放保存在当前页面内存中，刷新后清空。

| 一号弯 | GT3 驾驶舱 |
| --- | --- |
| ![单人计时](docs/images/falkenwald/solo.jpg) | ![方向盘、仪表及后视画面](docs/images/falkenwald/cockpit.jpg) |

### 视角、摄影与回放

单人按 **C** 依次切换近距追尾、远距追尾、引擎盖和驾驶舱，按住 **B** 后视，按 **H** 切换精简、纯净和完整仪表。双人使用 **1 / 2** 分别切换左右视角，新版手机也有视角、后视和 HUD 按钮。大厅设置可调整画质、分屏自动调节、座椅和驾驶舱视野。

按 **Esc** 暂停单人驾驶，查看分段成绩、理论最佳和当前页面的最佳圈回放。首次完赛前可以回看本圈。双人比赛结束后从结算页进入回放。支持 0.25 到 4 倍速、时间轴拖动、转播机位和 **V** 切换跟拍车辆。[查看双人回放界面](docs/images/falkenwald/replay.png)

单人驾驶或回放中按 **P** 进入摄影。双人也可从结算页进入。鼠标左键环绕，右键调整朝向，滚轮改焦距，WASD 移动，Q / E 升降，Shift 加速。调整焦距、光圈、对焦距离、曝光和倾角后可导出 3840 × 2160 PNG。

### 双人竞速

![双人分屏实测，左侧红色 01 号与右侧蓝色 02 号](docs/images/falkenwald/duel.jpg)

1. 启动下方服务，打开 [双人竞速](http://localhost:3000/?mode=duel) 或点击首页的「双人竞速」。选择 1、3、5 圈，默认 3 圈。
2. 两部手机打开 2.0 版 Racing Game Client，先后扫描同一个二维码。先加入的 P1 驾驶左屏红车，P2 驾驶右屏蓝车。第三台手机无法抢占席位。
3. 双方连接正常后自动倒计时。允许预踩油门，GO 后起步。同场轻碰撞，先完成规定圈数者获胜。长按手机「复位」返回最近检查点，停车 2 秒。长按「退出」会弃权。
4. 电脑按 Esc 暂停或继续。信号中断时冻结双方进度，30 秒内用原手机重连，统一倒计时后继续。首车冲线后另一位有 30 秒完赛。
5. 结算页显示成绩和累计比分。「再来一局」免扫码并交换发车位。屏幕归属和车辆编号不变。返回大厅清空比分。

| iPhone 15 · P1 | Android · P2 |
| --- | --- |
| ![iOS 双人手柄](docs/images/falkenwald/iphone.png) | ![Android 双人手柄](docs/images/falkenwald/android.png) |

两张截图来自同一局的不同时间点。[查看电脑分屏](docs/images/falkenwald/devices.jpg) · [查看真机操作方法和测试范围](docs/verification.md#双手机联调)

### 游戏特点

- **手机就是方向盘**：支持双向横屏、斜握和一键回正。左右各 1° 内保持直行，超过后转向力度随角度线性增加，35° 达到满舵。保持手机倾斜时，行驶中的车辆会持续转弯。
- **双拇指盲操**：左右半屏独立多点触控，支持同时按住和跨中线滑动；双指同按时刹车优先。
- **有反馈的街机驾驶**：前进极速 252 km/h，仪表和引擎声同步模拟 6 挡自动换挡。松开油门自然滑行，停稳后继续按住刹车 0.3 秒进入倒车，倒车上限为 45 km/h。
- **APEX GT3** 采用 Blender 制作的双车涂装。单人和 P1 使用红色 01 号，P2 使用蓝色 02 号。Anthropic 与 OpenAI 字标用于虚构的游戏涂装。
- **赛道环境**包含有高差和横坡的路面、起伏路肩、缓冲区、防护网、计时塔、车库与有顶看台。高画质开启局部动态阴影、湿地倒影和维修楼主窗实时反射，极致画质增加近景玻璃透射与云层采样。[本地打开七组同机位对照](docs/track-comparison.html) · [查看美术制作与素材来源](art/falkenwald/README.md)
- **听得到，也感受得到**：WebAudio 合成引擎、倒计时和碰撞音效；手机提供踏板短震、撞墙与冲线反馈。
- **单人扫码即可接管**：原生相机扫码后自动配对并触发 `3 → 2 → 1 → GO!`，也支持手动输入电脑地址。
- **本地运行、方便折腾**：Three.js 从本机托管，扫码模型内置于 APK；依赖准备完成后，游玩无需外部 CDN 或云服务。
- **单人失联自动制动**：控制帧过期时自动刹停；手机断开、锁屏或退到后台后，网页重新显示配对入口。

### 实际界面

| 电脑端：扫码配对 | 手机端：体感方向盘 |
| :---: | :---: |
| ![电脑配对页：扫码入口与局域网地址切换](docs/images/falkenwald/lobby.jpg) | ![Android 原生手柄：左红刹车、右绿油门、速度与转向角](docs/images/controller.png) |

配对页使用文档示例地址。请扫描自己电脑上生成的二维码。手机端为早期版本的实测画面。

## 开始游戏

### 1. 准备环境

| 用途 | 需要准备 |
| --- | --- |
| 电脑运行游戏 | Node.js 与 npm；当前已验证 Node.js 22；支持 WebGL 的现代桌面浏览器 |
| 手机体感驾驶 | Android 15+ 或 iOS 18+ 的 iPhone，带姿态传感器；扫码需要摄像头权限，也可手动输入地址 |
| 局域网连接 | 电脑与手机处于可相互访问的同一局域网；允许电脑上的赛车服务接收对应端口连接 |
| 从源码构建 Android | Android Studio、Android SDK 37，以及项目指定的 JDK 25 工具链 |

首次安装 npm、Gradle 和 Android 依赖需要联网。完成安装后，赛车网页与手机手柄通过局域网直接通信。

### 2. 启动电脑端

下载项目后，打开终端并进入**项目根目录**：

```sh
npm ci --prefix Server
npm start --prefix Server
```

在电脑浏览器打开 **[http://localhost:3000](http://localhost:3000)**，即可看到赛道和配对二维码。

服务默认监听 `0.0.0.0:3000`，终端还会输出本机可用的局域网地址。页面中的 IP 切换按钮可以重新生成对应网卡的二维码；请选择手机能访问的网段。

**先试键盘也可以：** 点击页面上的「先用键盘试驾」，等待倒计时结束后直接驾驶，无需安装手机端。

### 3. 安装 Android 手柄

新版 Android 调试包位于本地 `dist/APEX-Falkenwald-debug.apk`。从源码构建可运行下列命令。

```sh
cd StudioClient
./gradlew assembleDebug
```

Windows 使用 `gradlew.bat assembleDebug`。也可以用 Android Studio 打开 `StudioClient/`，等待同步完成后运行 `app`。

构建结果位于：

```text
StudioClient/app/build/outputs/apk/debug/app-debug.apk
```

已连接 USB 调试设备时，从项目根目录安装：

```sh
adb install -r StudioClient/app/build/outputs/apk/debug/app-debug.apk
```

安装后打开 **Racing Game Client**。调试 APK 使用本地调试签名，部分手机会要求手动确认安装来源；请核对来源后在手机上确认。

> Android 工程保持 `minSdk = 35`、`compileSdk = 37`、`targetSdk = 37`。Gradle 守护进程的工具链在 [`gradle-daemon-jvm.properties`](StudioClient/gradle/gradle-daemon-jvm.properties) 中固定为 **JDK 25**。首次构建可能自动下载对应工具链与依赖；Android SDK 路径请在本机 Android Studio 或未纳入版本控制的 `local.properties` 中配置。

### 4. 安装 iPhone 手柄

使用 Xcode 打开 [Racing Game Client.xcodeproj](IOSClient/Racing%20Game%20Client/Racing%20Game%20Client.xcodeproj)，选择自己的开发团队和目标 iPhone，运行 Racing Game Client。首次连接时允许摄像头和本地网络访问。最低 iOS 18，支持双向横屏。iOS 工程和 Android、电脑端共同使用本 Git 仓库。

### 5. 单人扫码、回正、发车

1. 让电脑与手机连接同一 Wi-Fi，或处于可互通的局域网。
2. 在电脑打开赛车网页；在手机打开 App，允许相机权限并横握手机。
3. 扫描电脑页面上的二维码，手机会进入手柄界面，网页自动倒计时发车。
4. 以舒服的角度握住手机。若方向有偏移，点击手机顶部的「回正」。
5. 按住右半屏加速，左右转动手机入弯；按住左半屏刹车。

不方便扫码时，点击「手动输入地址」，填写网页展示的 **电脑局域网 IP:端口**，例如 `192.168.1.10:3000`。该地址自动匹配最近打开的活跃网页房间，也可以输入完整二维码 `ws://…` 地址指定房间。

**不要在手机上输入 `localhost:3000`**：它指向手机自身，不是电脑。

### 单人操作速查

| 操作 | 手机手柄 | 键盘 |
| --- | --- | --- |
| 加速 | 按住右半屏 | `W` / `↑` |
| 刹车 | 按住左半屏 | `S` / `↓` |
| 倒车 | 停稳后继续按住左半屏 0.3 秒 | 停稳后继续按住 `S` / `↓` |
| 转向 | 左右转动手机 | `A` / `D`，或 `←` / `→` |
| 滑行 | 松开两侧踏板 | 松开加速、刹车键 |
| 回起点 | 「回起点」 | `R` |
| 校准方向 | 顶部「回正」 | — |
| 退出手机驾驶 | 顶部「断开重扫」 | — |
| 开关音效 | 电脑网页上的音效按钮 | — |

两侧踏板同时按住时保持制动，不会自动挂入倒挡。回起点会清空本次圈速计时。浏览器若未播放声音，先点击网页，再检查音效开关。

## 开发架构

项目由三个职责明确的部分组成。**车辆物理与圈速逻辑运行在浏览器内**，Node.js 服务负责静态资源、配对与消息转发，Android 和 iOS 负责采集输入和提供触觉反馈。

```mermaid
flowchart LR
    subgraph Phone[Android 或 iOS 原生手柄]
        Camera[CameraX + ML Kit / AVFoundation]
        Sensor[旋转向量 / Core Motion]
        Touch[Compose / UIKit 多点触控]
        Client[OkHttp / URLSession WebSocket]
        Haptic[震动与遥测界面]
        Camera --> Client
        Sensor --> Client
        Touch --> Client
        Client --> Haptic
    end
    subgraph Server[Node.js 局域网服务]
        HTTP[静态资源 / 网卡与二维码 API]
        Hub[WebSocket 房间路由]
    end
    subgraph Browser[电脑浏览器]
        Input[输入与驾驶状态]
        Physics[车辆物理 / 碰撞 / 检查点]
        View[Three.js / HUD / WebAudio]
        Input --> Physics --> View
    end
    HTTP --> View
    Client -->|50Hz 控制帧 + 踏板边沿| Hub
    Hub --> Input
    Physics -->|速度 / 圈数 / 碰撞事件| Hub
    Hub --> Client
```

### 技术栈

| 模块 | 技术与实现 |
| --- | --- |
| 网页渲染 | Three.js、原生 ES Modules、HTML/CSS、Canvas 小地图 |
| 赛车逻辑 | 纯 JavaScript 车辆状态机、直线与圆弧相切的闭合路线、纵断面和横坡、顺序检查点 |
| 音频 | 原生 WebAudio 实时合成，无外部音频素材 |
| 本地服务 | Node.js 内置 HTTP、`ws`、`qrcode` |
| Android UI | Kotlin、Jetpack Compose |
| iPhone | SwiftUI、Core Motion、AVFoundation、URLSessionWebSocketTask |
| 扫码 | CameraX 1.4.2、ML Kit 17.3.0 内置模型 |
| 实时通信 | OkHttp 4.12.0 WebSocket |
| 构建与测试 | Gradle Wrapper、AGP 9.3.3、Node 内置测试、JUnit |

### 目录结构

```text
.
├── README.md
├── Server/
│   ├── src/
│   │   ├── server.js           # HTTP、静态资源、二维码 API、WebSocket 启动
│   │   ├── roomHub.js          # host/controller 配对、接管、转发与心跳
│   │   └── network.js          # 读取并筛选局域网地址
│   ├── public/
│   │   ├── index.html         # 配对页与驾驶 HUD
│   │   ├── styles.css
│   │   ├── models/apex-gt3.glb # 共享车体、轮组和两套涂装
│   │   └── js/
│   │       ├── main.js        # 渲染循环、镜头、输入与网络整合
│   │       ├── duel.js        # 双车物理、同步计时、断线与胜负
│   │       ├── duelScreen.js  # 入场、分屏仪表和结算
│   │       ├── duelView.js    # 双镜头、特效和画质调节
│   │       ├── raceCar.js     # GT3 装配、车身材质、动态效果和跟车镜头
│   │       ├── raceSession.js # 配对、倒计时、驾驶、过期控制保护
│   │       ├── carPhysics.js  # 纯函数车辆动力学
│   │       ├── valley.js      # 日光、地形、植被、反射与空气透视
│   │       ├── meadow.js      # 近景植被与村落
│   │       ├── roadScene.js   # 湿路面、路肩、护栏、防护网和标记
│   │       ├── paddock.js     # 维修楼、控制塔、看台和人员
│   │       ├── lobby.js       # 大厅机位与小地图投影
│   │       ├── timing.js      # 分段、个人最佳与时间差
│   │       ├── cabin.js       # 驾驶舱仪表和后视画面
│   │       ├── director.js    # 轨迹记录与回放
│   │       ├── photo.js       # 摄影和多次采样
│   │       ├── track.js       # 赛道、备用赛车、护栏碰撞、检查点与圈速
│   │       └── audio.js       # 引擎、倒计时、碰撞与冲线音效
│   ├── test/                  # Node 协议、物理、会话与赛道测试
│   └── package.json
├── IOSClient/                 # iOS 工程及 Swift 联机测试
├── StudioClient/
│   ├── app/src/main/java/com/perny/racinggame/
│   │   ├── MainActivity.kt    # 扫码/驾驶状态与前后台生命周期
│   │   ├── sensor/            # 姿态采集、转向数学与校准
│   │   ├── network/           # 配对、50Hz 发送、RTT、遥测与事件
│   │   └── ui/                # 扫码页、双踏板手柄、震动反馈
│   ├── app/src/test/          # 姿态数学与真实本地 WebSocket 测试
│   └── app/src/androidTest/   # Android 仪器测试
├── docs/
│   ├── images/                # README 真实截图
│   └── verification.md        # 自动化和真机验证记录
└── dist/                      # 本地 APK 构建交付目录
```

网页没有额外打包步骤。修改 `Server/public/` 后刷新浏览器即可；修改 `Server/src/` 后需重启 Node 服务。Three.js 与 GLTFLoader 通过 `/vendor/three/` 和 `/vendor/three/addons/` 由本机提供。模型加载失败时，网页会切换到备用赛车。

游戏直接加载仓库内的 GLB。修改第四版车型后，可在仓库根目录用 Blender 5.2 重新导出。命令仅更新游戏模型，保留原始场景。

```sh
blender -b art/apex-gt3/v4/APEX-GT3-v4.blend --python-exit-code 1 -P art/apex-gt3/v4/export_game.py
```

### 房间与通信协议

单人房间允许新手柄接管。双人房间由一台网页主机管理两个独立席位，手机必须声明协议 v2。详见 [双人协议与公平性](docs/duel-protocol.md)。

```text
网页：ws://<电脑IP>:<端口>/ws?role=host&room=<房间ID>
手机：ws://<电脑IP>:<端口>/ws?role=controller&room=<房间ID>
```

二维码携带完整的手机连接地址。`room=latest` 选择最近打开且仍在线的网页；房间 ID 允许 1–64 个英文字母、数字、下划线或连字符。

手机以约 **50Hz** 发送控制帧，踏板按下或松开的瞬间额外立即发送：

```json
{"type":"control","steer":-0.65,"throttle":1,"brake":0,"seq":1024,"ts":1733824800000}
```

- `steer`：`[-1, 1]`，负值向左、正值向右。
- `throttle`、`brake`：`0` 或 `1`；两者同时为 `1` 时刹车优先。
- `seq`：递增控制帧序号；`ts`：客户端 Unix 毫秒时间戳。

| 消息 | 方向 | 用途 |
| --- | --- | --- |
| `room_ready` / `controller_connected` / `controller_disconnected` | 服务 → 网页 | 房间就绪、手机接入与断开 |
| `paired` / `host_connected` / `host_disconnected` | 服务 → 手机 | 配对结果与网页在线状态 |
| `action`，`action: "reset_car"` | 手机 → 网页 | 回到起点 |
| `telemetry`，`speedKmh`、`lap` | 网页 → 手机 | 速度和圈数回传 |
| `haptic`，`kind`、`intensity` | 网页 → 手机 | `wall_hit` / `lap_complete` 震动事件 |
| `ping` / `pong`，`clientTs` | 客户端 ↔ 服务 | 应用层心跳与 RTT 估算 |

手机收到 `paired` 且 `hostConnected=true` 后才进入驾驶；网页尚未打开时会等待 `host_connected`。单人网页连续 350 ms 没有收到新的手机控制帧时自动制动，双人网页同步暂停，服务另有 WebSocket 心跳检测。手机退到后台时主动释放踏板并断开连接。

### HTTP 接口

| 路径 | 返回/用途 |
| --- | --- |
| `GET /` | 赛车网页 |
| `GET /api/network-info?room=<房间ID>` | `room`、`port` 与 `endpoints[]`；每个候选包含 IP、WebSocket 地址、二维码 Data URL |
| `GET /api/active-room` | 最近活跃网页的 `{ "room": "…" }`；没有在线网页时返回 404 |
| `/vendor/three/*` | 本地 Three.js 模块 |
| `/ws` | WebSocket 升级入口，使用 `role`、`room` 查询参数 |

## 二次开发

### 调整车辆手感

从 [`carPhysics.js`](Server/public/js/carPhysics.js) 中的 `CAR_SPECS` 入手，可修改加速度、制动力、空气阻力、前进/倒车上限、转向响应和倒车等待时间。

```js
import { createCarState, stepCarPhysics } from './Server/public/js/carPhysics.js';

const initial = createCarState({ x: 0, z: 0, heading: 0 });
const next = stepCarPhysics(initial, { steer: 0.3, throttle: 1, brake: 0 }, 1 / 60);
```

物理函数不依赖 DOM 或 Three.js，适合直接写单元测试。位置和速度使用米、米/秒，`dt` 使用秒；`heading=0` 朝世界坐标 `-Z`，正方向转向 `+X`。接入车身模型时，注意网页使用 `rotation.y = -heading`。

### 制作新赛道或车辆

修改 [track.js](Server/public/js/track.js) 中的 `LAYOUT` 和 `PROFILE` 来调整弯道及坡度。`populateTrackScene()` 构建赛道，`resolveTrackCollision()` 约束护栏碰撞，`updateLapProgress()` 负责计圈。车辆由 [raceCar.js](Server/public/js/raceCar.js) 加载 v4 模型，缺失时使用备用几何。

更换线路后，应同步检查发车位置、护栏宽度与 [lobby.js](Server/public/js/lobby.js) 中的小地图坐标映射、赛道旁建筑和路标位置。新增车辆外观应继续保留前轮、车身侧倾和刹车灯的更新接口。

### 扩展手柄或接入其他设备

- 姿态映射、死区、线性转向、近平放保护与回正逻辑位于 [`SteeringMath.kt`](StudioClient/app/src/main/java/com/perny/racinggame/sensor/SteeringMath.kt)。
- 踏板布局和多点触控位于 [`ControllerScreen.kt`](StudioClient/app/src/main/java/com/perny/racinggame/ui/ControllerScreen.kt)，震动逻辑位于同目录的 `HapticHelper.kt`。
- 想接入其他控制器，可以实现上述 WebSocket 协议，以 `role=controller` 加入房间；请保留踏板松开事件、持续控制帧和心跳，避免触发失联制动。
- 新增动作时，需要同时修改 Android 和 iOS 客户端、`roomHub.js` 的转发白名单和网页接收处理；不应把游戏物理重复实现到服务端。

### 更换端口

macOS / Linux，在项目根目录执行：

```sh
PORT=3001 npm start --prefix Server
```

PowerShell：

```powershell
$env:PORT = 3001
npm start --prefix Server
```

二维码会使用服务实际监听的端口生成，不需要手动修改 Android 源码。

## 测试与验证

从项目根目录运行服务端与游戏核心测试：

```sh
npm test --prefix Server
```

Android JVM 测试、Debug 构建与 lint：

```sh
cd StudioClient
./gradlew testDebugUnitTest assembleDebug lintDebug
```

macOS 可在仓库根目录运行 `node IOSClient/Tests/run.mjs` 验证 Swift 客户端和房间服务。安装 Playwright 和 Chromium 后，运行 `FULL_RACE=1 node Server/scripts/duel-smoke.mjs` 可验证浏览器双车整圈对战和再赛。详见 [验证记录](docs/verification.md)。

## 常见问题

**手机扫了码却连不上？**

先确认服务已启动，电脑和手机处于可互通的同一网络；切换网页下方的 IP 按钮，或手动输入电脑的 `IP:端口`。访客 Wi-Fi、AP 隔离、防火墙或错误网卡地址都可能阻止连接。程序只读取并筛选网卡地址，不修改系统网卡、路由、代理或 DNS。

**手机提示等待电脑上线？**

先在电脑打开赛车页面，再重新扫码。手动输入 `IP:端口` 默认选择最近打开的在线房间；多个网页同时运行时，直接扫码可以明确选中对应窗口。

**车一直向某一侧偏？**

以舒适角度横握后点击「回正」。手机几乎平放时会保留上一帧方向以避免姿态奇点，适当抬起屏幕再驾驶。

**音效没有播放？**

先点击电脑网页，满足浏览器音频播放的交互要求，再检查网页音效开关和系统音量。

**感觉有延迟？**

优先使用信号稳定的同一局域网，减少网络拥塞。早期单人真机 Wi-Fi RTT 记录约为 24–54 ms，最后一次观察约 30 ms，尚未达到设计中的 `<15 ms` 目标。界面展示的是各客户端与服务之间的 RTT 估算，不是传感器到屏幕的端到端延迟保证。

## 项目边界与开源说明

- 当前支持**局域网单人计时和双人竞速**；没有账号、排行榜服务或云端存储。
- Android 允许明文 `ws://` 局域网通信，服务尚无鉴权、TLS 或公网部署配置。如要扩展为互联网服务，需要先补齐相应边界。
- 发布源码时，请将 `node_modules/`、`.gradle/`、`build/`、`local.properties`、签名密钥及本机配置排除在版本控制之外；`docs/images/` 应随 README 一起提交，保证 GitHub 上的截图可见。
- 当前安装包为 Debug 构建；面向正式发布时，应由维护者自行配置 Release 签名，并通过 GitHub Releases 分发 APK。
- 本项目采用 [Apache License 2.0](LICENSE)，许可证沿用远程仓库已有设置。第三方依赖的许可证与版权声明仍应分别保留。

欢迎围绕新赛道、驾驶手感、控制器兼容和可复现的性能问题提交改进。修改物理、通信协议或转向算法时，请同时补充对应测试和复现步骤。
