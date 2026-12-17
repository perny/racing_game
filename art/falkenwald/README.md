# 鹰林环形赛车场美术记录

Falkenwald Ring 是一条虚构的山谷赛道。长度 4321.92 m，16 个弯，最高点 61 m，最低点 −4 m。发车直道两侧分别是维修楼和有顶看台。上坡后进入开阔山脊，下坡时看到林线和谷底村落，最后从林间连续弯回到维修区。

## 赛场观察与取舍

[七个机位的改造前后对照](../../docs/track-comparison.html)可直接在本地浏览器中打开。左右两幅都来自本机游戏，原始场地照片仅作参考。

- 对照 [红牛环维修楼实拍](https://www.redbullring.com/en/location/pit-building/)里的山坡、深色玻璃、对面看台和露台人群。原先俯视时树木像散点，林下和草甸一样亮。现在用多尺度噪声确定林地，地面用同一分布计算树下暗部，针阔叶树的高度、颜色和疏密随位置变化。外围树木按三角形重心坐标落在起伏山坡上。画质切换只改变实例数量。
- 维修人员的连体服、袖口、护膝、头盔和面罩采用项目内设计的截面网格。观众按小组入座，身形、前倾、交臂和举手机姿势有差异。车库屏幕使用示例计时图案。人员属于原创场景模型，装备没有按特定车队复刻。

- [Spielberg 的赛道介绍](https://www.redbullring.com/en/events-tickets/formula-1/formula-1-circuit/) 用于研究山谷中的高差、远方山脊和开阔制动区。弯道半径、位置与纵断面见 [track.js](../../Server/public/js/track.js)。
- [Brands Hatch 看台视点](https://www.brandshatch.co.uk/grandstands) 用于研究观众与坡道、林线和弯道之间的视线。地面层依次布置路肩、缓冲区、护栏、立柱和防护网。低机位能看到护栏的折面，转播机位可越过护网观察入弯。
- [ADAC GT Masters 公开测试日](https://www.adac-motorsport.de/adac-gt-masters/news/2026/bmw-beim-offiziellen-test-am-red-bull-ring-vorne/) 用于观察非正赛时车库的使用密度。这里布置了 27 间车库，11 间开放，另有计时台、运输车、维修人员和旗帜。看台保留大片空座。建筑、车库编号和赛道广告在项目内制作。
- [Preetham 等人的日光模型研究](https://graphics.stanford.edu/~henrik/papers/egwr99/egwr99.pdf) 用于理解天顶和地平线的亮度差。项目用实拍 HDR、定向日光、天光、距离雾与朝向太阳的薄霾近似，天空与阴影共用太阳方位。16:00 表示画面的艺术设定。

## 本地资源

贴图位于 [Server/public/textures](../../Server/public/textures)。下列资源采用 [Poly Haven 的 CC0 许可](https://polyhaven.com/license)。运行时由本地 Node 服务提供，游玩不需要访问素材网站。

| 来源 | 仓库文件 | 处理 |
| --- | --- | --- |
| [Alps Field](https://polyhaven.com/a/alps_field) | alpine.hdr、peaks.jpg | 2K HDR 光照和 8K 色调映射全景。高及以上画质延后加载远景，支持的最大纹理尺寸不足时沿用 HDR |
| [Asphalt 02](https://polyhaven.com/a/asphalt_02) | asphalt.jpg、asphalt-normal.jpg | 4K 漫反射和 OpenGL 法线图，运行时采样至 2K。轮胎橡胶、补缝、起跑格和积水独立生成 |
| [Grass Path 2](https://polyhaven.com/a/grass_path_2) | grass.jpg | 2K 漫反射。远处分层采样，近处叠加几何草丛和花朵 |
| [Rock Face](https://polyhaven.com/a/rock_face) | rock.jpg | 2K 漫反射，用于中远景起伏山脊 |
| [Fir Tree 01](https://polyhaven.com/a/fir_tree_01)、[Fir Sapling](https://polyhaven.com/a/fir_sapling)、[Tree Small 02](https://polyhaven.com/a/tree_small_02) | fir_tree_01.png、fir_sapling.png、tree_small_02.png | 将带材质的 Blender 模型离线渲染为透明树冠，远处分批实例化。近树、林下灌木和村庄由 meadow.js 构建 |

在项目根目录可用 Blender 重新生成树冠。下载对应的 .blend 和材质并保留相对路径，逐个替换示例中的模型名。控制塔和驾驶舱的命令会重新导出对应文件。

```sh
blender -b /path/to/fir_tree_01.blend -P art/falkenwald/canopy.py -- "$PWD/Server/public/textures/fir_tree_01.png"
blender --background --factory-startup --python art/falken-pits/control.py
blender -b art/apex-gt3/v4/APEX-GT3-v4.blend --python-exit-code 1 -P art/apex-gt3/v4/export_cockpit.py
```

## 渲染边界

- [valley.js](../../Server/public/js/valley.js) 在车库、山脊与林段采集三组静态环境贴图。车身换区时切换反射。高画质以上的路面积水按车辆附近的路面切平面重绘倒影，坡道远端淡出为环境光照。水膜用折射率 1.333 估计光线穿过薄层后的贴图偏移。
- [paddock.js](../../Server/public/js/paddock.js) 在高及极致画质下，为可见的维修楼主窗按当前镜头绘制 1024 × 512 平面反射。两层共用一个反射平面，玻璃弯曲和边角视差为近似。70 至 130 米渐变到静态看台投影，低、中画质及护栏玻璃沿用静态投影和环境光。极致画质在近处叠加折射率 1.51 的透射材质。
- 干燥进程按驾驶时间驱动，480 秒时达到保留湿度的下限。抓地力取决于路面种类和距行车线的距离。积水斑纹只影响画面，未模拟逐轮水滑。林线贴片、村庄和维修人员供赛道视距观看，自由镜头贴近后能看出简化。
