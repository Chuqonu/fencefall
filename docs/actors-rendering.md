# V14 战场渲染复盘

## 复现方式

在隔离副本运行。独立包由主交付脚本构建。浏览器脚本需要系统中已有的 Chromium 和 Python Playwright，游戏自身不依赖这两项。

```sh
node --test tests/actors-*.test.mjs tests/v11-webgl2-and-camera.test.mjs tests/v9-gta6-ux-motion.test.mjs tests/fence-shoulders.test.mjs tests/boss-warning.test.mjs
python scripts/actors-review.py --backend both --seed 14017 --stage 200 --out /tmp/fencefall-scenes
python scripts/actors-review.py --backend gl --portrait --scenes walker,boss_warden,boss_abyssal,boss_corpse_ball --out /tmp/fencefall-near
python scripts/actors-review.py --backend both --stage 260 --scenes immune,frontier,barrage,entry --out /tmp/fencefall-finale
python scripts/actors-review.py --backend both --scenes empty,close,crowd,bosses --frames 26 --warm 8 --no-capture --out /tmp/fencefall-times
npm run build
python scripts/check-browser.py --out /tmp/fencefall-package
```

脚本拦截浏览器全部请求，只从指定副本读取本地模块或独立包。使用无账户、无服务工作线程的临时离线上下文。场景图和渲染压力由固定种子生成。近景通过裁切相机视锥重新光栅化。模拟敌群的耗时单独统计，不能推算通关时长或真机帧率。完整游戏另记首次绘制与战斗操作。

## 第一轮 · 城市场景

- 原始提交 `2b9c6a5` 的独立包遇到 HUD 引用错误后降级。修复后的 `e6e6473` 可作 WebGL2 对照。Chromium 156 云端 SwiftShader 下空场实际帧率约 4.8。原先统计使用截断到 100 ms 的时间步，低帧率时明显高估。
- `8416bf6` 改为读取连续帧实际间隔。软件渲染使用一张静态城市 HDR 颜色与深度缓冲，保留车辆、道路和桥体遮挡，再叠加移动灯池、演员、特效、城墙和镜头变化。原生硬件路径仍动态绘制环境。软件路径减少云层、路面波纹和灯牌的持续刷新。
- 单独勘察显示原始大门横梁挡住出生区。抬高横梁，LED 牌根据章节显示编号。首领从同一条道路的场外段接近，预警期间不在可命中列表中。

## 第二轮 · 连续动作与战场标记

- 三维版把 30 种现有敌人的身体拆为关节、装甲、武器和发光件，共用三档带倒角的索引网格。关节使用实际世界深度，材质遮罩在首次出现角色时生成一张 384 × 192 图。每档一批提交。焦点敌人的双脚各有接地阴影。
- 动画与血条使用同一份只读快照。完整 ID 错开初相，游戏步幅按真实前进距离积分。脚掌支撑期间抵消身体前进，靠墙落脚后独立挥臂。冻结、击退、暂停、升级选卡和后台切换不重置步相。Canvas 保留原来的矢量造型，前景、精英、首领用连续姿态，远处人群共享 12 档姿势。
- 新增六章光照与环境配置。护板、棱镜、引导炮击等关键层数使用分段槽显示。首领、引导者有专属数字避让区域。邻近的免疫、抵抗提示在一秒内合并。自适应 3D 缓冲降到 0.72 倍时，透明 HUD 保留至少 1 倍 CSS 分辨率。
- 限制为本地验证。阶段性测试 40 项通过，包含 8 个战役节点的真实波次预警接续、冻结击退、关节有界性和标签避让。脚本在浏览器测试中记录 GL 错误，启动独立包还检查输入与实际渲染后端。
- 06:44 UTC 在共享云端 Chromium 156.0.8078.79、SwiftShader、360 × 640、DPR 1、种子 14017 下预热 8 帧并取 26 个 RAF 时间戳。四类场景依次运行，自适应清晰度随负载变化。11 个首领同屏只作压力夹具。

| 场景 | GL 实例绘制 fps | GL 合并索引实验 fps | Canvas CPU 光栅 fps |
|---|---:|---:|---:|
| 空场 | 17.24 | 20.00 | 60.00 |
| 前景 15 怪 | 15.31 | 15.79 | 50.01 |
| 91 混编 | 12.71 | 14.15 | 16.67 |
| 11 首领 | 12.93 | 10.64 | 42.87 |

索引实验近景三图像素一致，但不同场景收益混合，暂保留实例绘制。完整独立包同机另一次共享负载抽样中，手机 GL 与强制后备、桌面 Canvas 的首场 RAF 分别为 8.4、17.5、7.3 fps，FCP 分别为 5300、1432、2404 ms。硬件 GPU、真实手机、持续运行时显存峰值尚需复核。后续继续减轻冷启动与大波特效开销。

## 第三轮 · 六名章末首领与反击信号

观察旧关和 S260 的实战图，发现首领名与弱点在上下两处重复显示，免疫弹字盖住角色，密集炮弹的落点在墙前难以辨认。取消浮在身体上的重复入场卡，只在天际牌和真实通道显示预警。普通血条与状态图标按透视避让首领。红色弹头和墙沿箭头用实际速度计算落点，射程不够、已过期和已被打断的炮击不会留下假标记。降低受击全屏红闪，墙体损失显示负数。

六种形态在两个渲染器都读取战斗内的护板、潮汐、元素、炉温和炮击计时。老关、其他任务中同种敌人与无尽保留原造型。额外曲面剖面只在首次出现带圆盘的首领时创建。

| 章末 | 角色 | 可见反馈 |
|---|---|---|
| 210 | 重闸守卫 | 双门与十二格锁体，护板剥落后露出调节器 |
| 220 | 深渊领航员 | 铜罗盘摆针和涨潮时展开的双鳍 |
| 230 | 反相使者 | 两色轨道，中央晶体和四片棱镜记录吸收元素与层数 |
| 240 | 断崖炮长 | 履带底盘、双炮口蓄力，支架随目标锁定展开 |
| 250 | 熔盐巨像 | 冷盐结晶、开合炉闸和两排温度标 |
| 260 | 食日者 | 偏心月盘、日轮与胸核，半血转入双臂炮击姿态 |

程序化近景和连续试跑可重复执行如下命令。

```sh
python scripts/actors-review.py --backend both --stage 260 --portrait --width 420 --scenes finale,finale-charge --out /tmp/fencefall-eclipse
python scripts/actors-review.py --backend both --stage 240 --scenes entry,wall,salvo --out /tmp/fencefall-battery
python scripts/actors-battle.py --stage 260 --route breach --seed 14017 --chain --width 360 --height 740 --out /tmp/fencefall-260
```

试跑脚本通过已有测试入口传种子，使用临时旧档夹具，战斗中按实际控件选择构筑、领奖与超载。RAF 采样器按游戏状态区分开局、中段、入场和首领，排除暂停及选卡，不改动引擎时钟。回归覆盖六个章节的读取边界、同类标签时间窗、飞弹与角色间的帧间同步、近景遮挡、打断后特效消失。阶段性检查 48 项通过。

## 第四轮 · 独立包 S260

07:20 UTC 的 360 × 740 中文离线样本采用第 259 关通关的合成旧档、破阵路线、连选和种子 14017。实战胜利，917 杀、11 次超载，游戏时钟 120.25 秒，城墙 163859。控制台无错误，WebGL2 错误码为零。447 个有效战斗间隔的 RAF 为 7.32 fps，P95 233.3 ms。入场窗口 22 个间隔为 10.39 fps。3D 分辨率降到 0.72，HUD 保持 1 倍。FCP 为 6220 ms，包含浏览器拦截大包与其他进程争用的时间。

实图暴露出三处问题。回流玩家仍会在 S260 首波看到教学手势，现统一读取真实关卡号。半血时狂暴提示出现两次，已共享局部时间窗。密集碎冰会同时产生多份屏幕字、闪光与粒子，现按元素反应和屏幕区域归并。45 个同区碎冰事件只显示一条带次数的提示。显示聚合不改战斗与音频事件。

## 第五轮 · 炮塔与贴图预算

旧版拖动瞄准时按 36 个角度、转速、弹种和连射状态反复绘制整座炮塔，每次重新提取法线和发光图。保留原版炮头与底座素材，改为底座独立、炮头绕实际炮耳轴转动，镜头内按后坐力与换弹下沉量对齐枪口。射线和弹头共用枪口坐标。补足第六级齐射的 16 管形态，并让冰、火、电弹种正确传入烘焙器。

Chromium 156 SwiftShader 单独测试 72 帧扫角，旧版缓存 32 组贴图约 32 MiB，改版 7 组共 4,587,372 字节。两次新版测试的 JS 提交 P95 为 6.2 和 7.4 ms，旧版一次为 23.1 ms。计时不含完整背景与战斗开销。80 次高速切换组合触发 30 次逐出，末帧 33,160,176 字节，批次提交前短时峰值 33,749,976 字节。帧末软渲染预算 32 MiB，硬件 48 MiB。统计口径为 RGBA8 图和各级 mip 的逻辑字节，不含驱动填充、帧缓冲或画布。

## 第六轮 · 首帧材质与图形上下文

启动抽样中，大块地面、墙体与都市立面贴图曾同步占用主线程。首帧改用 128 像素的即时材质。当前章节单独使用本包自身生成的 Blob Worker，分批移交 11 张完整材质图，全部就绪后同时替换。受限页面无法创建 Worker 时，同一套计算分帧执行，每段以 4 ms 为目标，单次行组、上传与浏览器调度可能超出。切 2D 时可终止未完成的任务，回到同一画面时继续加载。每批次回收对象 URL。静帧菜单与暂停页面只在完整组交付后多绘一次。

原版与分帧版的 512 像素荒原 11 张材质逐图校验一致。独立包确认 Worker 实际运行。ESM 浏览器测试覆盖阻止构造、切换场景、恢复绘制与强制丢失 WebGL 上下文。首次恢复出现 1282，原因是把上一代的纹理、帧缓冲与顶点对象交给了新上下文删除。改为丢失时释放旧对象，随后重建，复测恢复后错误码为零。贴图组全量约 14.67 MiB，软渲染在两个不同章节之间切换后约 29.33 MiB。

~~~sh
python scripts/actors-hero.py --stress --out /tmp/fencefall-hero
python scripts/actors-materials.py --modes worker,blocked,resume,restore --drain --out /tmp/fencefall-materials
python scripts/actors-materials.py --modes worker --stages 1,210,220,230,240,250,260 --out /tmp/fencefall-biomes
~~~

## 第七轮 · 软件光栅与冷启动

2026-12-29 07:53 UTC，在同一云端四核配额下错开重负载，Chromium 156.0.8078.79，SwiftShader，CSS 375 × 812 触控与 1920 × 1080 鼠标，DPR 1。用四个隔离副本的单文件独立包交错冷启动，各设备和版本分别重开四次浏览器，总计 32 次。只从回环地址读取当前独立包，所有其他请求拦截。每次真实按开始键并校验开局种子 14017。有效首帧取 FCP 和可点击检测的较晚者。战斗时延从第一次按下至首个可见战斗状态后的下一次 RAF。帧率覆盖最初约 2.2 秒或 40 帧。以下各列分别取四次中位数。全部 32 次实际启用 WebGL2，有效首帧最大 800 ms。

| 设备与版本 | 有效首帧 ms | 按下至战斗 ms | 开局 fps | 帧间隔 P95 ms |
|---|---:|---:|---:|---:|
| 窄屏 · 同步材质 | 442 | 2009 | 15.68 | 100 |
| 窄屏 · 仅异步 | 480 | 1186 | 12.32 | 158 |
| 窄屏 · 逐级降分辨率 | 456 | 1122 | 16.17 | 150 |
| 窄屏 · 稳定预算 | 464 | 1190 | 17.84 | 142 |
| 桌面 · 同步材质 | 548 | 2159 | 6.52 | 200 |
| 桌面 · 仅异步 | 550 | 1694 | 6.13 | 233 |
| 桌面 · 逐级降分辨率 | 572 | 1176 | 15.12 | 150 |
| 桌面 · 稳定预算 | 548 | 1199 | 16.63 | 142 |

四个副本共用当时的玩法和界面。同步材质为 eafd851 的渲染代码，已包含前五轮优化。仅异步对应 0a900ea。后两组还把同一管线的着色器链接集中提交，失败时仍逐段打印编译诊断。选择稳定预算，软件 GL 的战场初始上限 324 × 576，总像素受控，持续慢帧后再降至 288 × 512。战场文字保持独立 CSS 1 倍，桌面本次为 608 × 1080。只有软件 GL 从四分之一线性分辨率开始辉光。硬件卡保留原始分辨率设置和辉光层次。副作用是大屏软渲染的模型边缘较软，窄屏 P95 仍高于同步版。点击至战斗和有效首帧是不同指标。

同机 S260 固定场景另测 608 × 1081 的战场，16 帧预热、44 个 RAF 时间戳，空场、15 个近景单位、91 混编、11 首领依次运行。同步方案 8.14、7.17、6.75、6.53 fps。稳定方案 22.63、17.09、11.62、9.81 fps，关节缓冲无丢件。此处忽略大厅、整局操作和关卡推进，仅报告合成场景的真实浏览器绘制。这些结果来自云端软件渲染，尚未测量真实手机和独立显卡。

~~~sh
python scripts/actors-startup.py old=../old/dist new=dist --rounds 4 --out /tmp/fencefall-startup.json
python scripts/actors-review.py --backend gl --stage 260 --width 608 --scenes empty,close,crowd,bosses --warm 16 --frames 44 --no-capture --out /tmp/fencefall-608
~~~

## 第八轮 · 阵型、翼面和接地

斜切编队加入后，横移身体仍朝正前，乌鸦外翼也像一排同长尖刺。改成按自发位移的前后朝向插值，盾面、躯干、足印和甲壳同步转动，击退保持原方向。乌鸦分两层长短错开的弯曲飞羽，前缘和眼部提亮。蜂后翅膀有封闭截面和独立铰链，六足连接胸腹。四足兽分别调整脊柱起伏、四肢相位、足爪锁地和冲击重心。空中近墙攻击仅累加实际可行动的悬停时间。90 与 120 Hz 为离散步进的采样测试，未在对应刷新率的手机上测量。

发现地面硬件和敌群两次提交同一份模型。移除重复提交前后，375 × 667、S260、91 混编的末帧绘制调用从 18 降至 14。该轮两次独立的 35 个 RAF 间隔样本为 5.06 和 8.40 fps，云负载随时变化。网格流按需扩容，有明确容量上限和丢件计数。

湿地光迹从关节发光点沿相机反射射线投到路面，与粗糙度、水量、遮蔽及边缘掩码相乘。每张道路额外 16 KiB，最多 80 个光迹，给首领预留 16 个。复用接地批次，未叠加历史帧。S1 同一渲染上下文两轮正反顺序，各 11 个间隔，91 怪开、关反射的 RAF 中位数 6.11 与 6.20 fps，15 怪 9.30 与 9.71 fps。该短样本用于观察量级。

~~~sh
python scripts/actors-review.py --backend both --stage 204 --width 375 --scenes crossing,flight,step --out /tmp/actors-march
python scripts/actors-review.py --backend both --portrait --stage 200 --width 420 --poses 4 --scenes crow,wasp,boss_wasp_queen,hyena,lizard,frostbeast --out /tmp/actors-form
python scripts/actors-review.py --backend gl --stage 1 --scenes close,crowd --reflection-pairs 2 --warm 8 --frames 12 --no-capture --out /tmp/actors-wet
~~~

## 第九轮 · 无尽硬件贴图与显示尺寸

由通关转入无尽时，十种常用地雷、飞行器、炮弹等准备贴图会一起读取像素并生成法线。软件 GL 依据小型道具实际投影尺寸分级，主炮和大型车辆仍保留细节。Chromium 156、SwiftShader、S200，六组交错重载同一浏览器的 ESM 页面。每组首次创建十项硬件贴图，JS 提交中位数 290.5 → 220.3 ms，同步读取结束 360.1 → 236.6 ms。RGBA8 含 mip 逻辑字节 9.56 → 3.34 MiB。此处只计贴图创建，玩家看到的关卡切换还包括界面与完整绘制。

战斗 HUD 频繁改变文字后，读取显示尺寸会强制布局。两条路径现在缓存 ResizeObserver 通知之间的尺寸。滚动时不缓存位置。稳态连续 12 帧从 12 次测量降至 0，翻转和单次触控各即时读取 1 次。不支持观察器的浏览器继续直接测量。

~~~sh
python scripts/actors-hardware.py --fresh --pairs 6 --width 324 --out /tmp/actors-hardware
python scripts/actors-viewport.py --frames 12 --out /tmp/actors-viewport
~~~

## 第十轮 · 断索、扫灯、轨道与中枢

S261–300 两条路径均从实际战场读取绳索端点、剩余追击者、显形宽度、断电、轨道闸线及主核脉冲。S300 晨星主宰并排使用悬浮日环、三个可拆结构和中央主核。前三段打掉的装置在最终战从模型上移除，剩下的结构按脉冲位发亮。全部拆除后主核仍可以蓄能。用真实章节首领、断索后的追击与四种脉冲检查存读档和显示状态，无尽不继承章节机制。

旧 S299 通关合成档、S300、种子 14017、破阵、连选，360 × 700 中文触控实玩。在 tick 7090 录得 42 次爆炸、10 个火旋风和 49 枚在途弹丸。原图大片白色遮没首领。按屏幕邻近位置与属性合并重叠爆心，保留较新、较强的一次和暴击火花，视觉层降到 5 个爆心、2 个火旋风。真实弹丸、伤害、敌方警告和引擎危险区未变。连击计数避开上方血条。调整前后各完整胜利一次，游戏内 121.07 与 115.38 秒。实玩按键与卡牌时点不同，不能据此推算胜率或难度变化。回放使用相同序列化状态，不含 DOM 及之前的短暂事件队列。

~~~sh
python scripts/actors-battle.py --archive-boss --stage 300 --seed 14017 --route breach --renderer canvas2d --lang zh --width 360 --height 700 --chain --out /tmp/actors-run
python scripts/actors-review.py --backend both --stage 300 --seed 14017 --width 375 --recorded /tmp/actors-run --scenes arrival,charge-0,moving,open,volley --out /tmp/actors-replay
python scripts/actors-review.py --backend both --stage 300 --width 375 --scenes finale-charge-mix,finale-charge-core-mix,finale-charge-light-mix --volley --out /tmp/actors-mixed
~~~

实际按键时机可能导致某个命名快照没有出现，请按运行目录的 state-*.json 文件选择回放场景。近景还可使用 --portrait 与 --poses 4。

## 第十一轮 · 侧炮导轨与准星

无尽 W65 起，地面箭头只框出当前需要拦截的三分之一区域。橙色随瞄准时长自下向上切换为青色。剩余 1.35 秒进入红色警戒。按住 0.8 秒后切到下一路或清除标记，近完成阶段仍留轨道。导轨位于敌人下方，两端共享指挥器给出的目标与进度。W65 英文 320 × 568 触控 Canvas 完成左路拦截，W80 中文桌面 1120 × 760 WebGL2 1 倍速键盘完成左、右两路，后者耗时 3.883 / 8.4 模拟秒。首次在每步等待屏幕截图，第二路超时。改为由页面每帧记录键盘与拦截状态，保留失败样本。

实测超载叠加进场镜头会把 S300 头部推到固定 HUD 下方。将支点平移至上沿，首领接近时逐渐下移 8 逻辑像素，限制早期推近，过 y155 恢复。硬件投影、软件合成采样、Canvas 与瞄准使用同一镜头变换。后坐改为短促竖向位移，枪座固定在甲板。帧间减弱动态时不施加震动或推近。四种纵横比、四组镜头、45 个地面和甲板位置的解析投影与逆向触点误差小于 0.001 逻辑像素。真实浏览器两条渲染器各完成八个触点采样，包含横竖切换、滚动、首领接近、出生、超载、减弱动态。

~~~sh
python scripts/actors-review.py --backend both --stage 1 --width 360 --scenes lane-left,lane-middle,lane-right,lane-held,lane-near,lane-cancelled --out /tmp/actors-lanes
python scripts/check-lanes.py --sample /tmp/w80.json --input keys --direct --lang zh --width 1120 --height 760 --renderer webgl2 --out /tmp/actors-w80
~~~

侧炮独立包交互使用战役模拟脚本生成的无尽波次现场副本，不能使用玩家存档。

## 第十二轮 · 小屏轮廓与大波成本

软件 GL 在动态分辨率降至 288 × 512 后，远处首领和主炮边缘同时发虚。对照 288、324、375 像素宽的场景缓冲和输出分辨率，另试了远距离曲面替代方案。后者没有稳定收益，保留原网格。f6e2bd9 裁掉装备四周的全透明区域，缩短大波中无影响的灯光列表，在最后一遍着色中直接还原至显示尺寸。长期高负载时分两级退让。HUD 独立分辨率维持至少每 CSS 像素 1 个像素。

12 月 29 日 09:51–10:04 UTC，4 CPU 配额，Linux Chromium 156.0.8078.79，SwiftShader，其他人为重负载暂停。按相同顺序、相同镜头使用种子 14017，两版交替正反各一轮。自动画质，每段预热 9 帧后采 24 帧，读实际 RAF 间隔。旧版以 8057792 的渲染层为准。以下为每秒帧数，四个场景分别是 15 只近景、91 只混战、S300 蓄力及 49 枚在途弹丸。

| 视口宽度与版本 | 近景 | 混战 | 蓄力 | 弹群 |
| --- | ---: | ---: | ---: | ---: |
| 375 旧 | 17.92 | 14.01 | 16.63 | 18.40 |
| 375 新 | 19.58 | 14.15 | 16.33 | 21.23 |
| 608 旧 | 16.24 | 11.22 | 14.53 | 17.58 |
| 608 新 | 15.95 | 11.80 | 13.40 | 16.24 |

较宽画面上，新方案的清晰度收益伴随部分场景约 1 帧每秒的代价。合成密集关与实际存盘重绘共用控制器，前两列为测试阵型，后两列为实战记录重绘。重绘不含菜单、DOM 及此前弹出的瞬态数字。

同一时段另用 16 个全新浏览器进程打开本地回环上的单文件包，各设备、各版本 4 次。375 × 812 有效首屏中位 604 → 512 ms，按下开战至首次战斗绘制后下一帧 1188 → 1176 ms，开局 17.08 → 18.01 fps。1920 × 1080 分别为 634 → 554 ms，1302 → 1133 ms，13.27 → 17.00 fps。有效首屏取浏览器 FCP 和开战按钮可命中时刻的较晚者。该次使用过载阈值微调前的候选版本，阈值要在连续 90 帧后才会触发。四次样本不足以证明小幅差异具有统计显著性。

~~~sh
python scripts/actors-detail.py before=/tmp/actors-before final=. --width 375 --quality auto --rounds 2 --warm 9 --frames 24 --recorded /tmp/actors-run --scenes close,crowd,charge-0,open --capture --out /tmp/actors-detail
python scripts/actors-startup.py before=/tmp/actors-before/dist final=dist --rounds 4 --out /tmp/actors-start.json
~~~

## 第十三轮 · 火池、瞄点与浮字

S300 试炼种子 15077。温压与干冰混合构筑曾让 60 个爆心、32 片火池、70 枚在途弹丸一起把晨星主宰照白。对照同一战斗状态重绘，重合火池保留最有代表性的火线，独立落点、不同种类、进化状态、敌方警告和地雷各自保留。Canvas 避开放大弱点区域的光晕。GL 外缘按每片火的真实点燃时间展开，前 320 ms 有明显的点火轮廓，减少动画后保留静态边界。主核在待机和蓄力之间切换蓝、橙两色。

实包英文 375 × 812 发现顶部的超载横幅盖住扫灯计数，远处的狂暴大字盖住整列守卫。32262f0 将短通知移到城墙左侧，普通小队在远处共享一个浮字避让区。中文 320 × 568 复测还发现 Canvas 重复显示觉醒、升级，已去重。

上述实包测试采用合成旧档、离线请求拦截、同种子按钮操作。实战开局由固定种子的本地测试入口触发，选卡、变速、超载使用浏览器真实输入。S300 种子 14017 的英文 375 × 812 WebGL2 从开局到胜利共 120.03 游戏秒，524 个活动帧间隔，10.93 fps，峰值 39 个敌人、98 枚弹丸。后续服务器繁忙时，同为低优先级进程，英文 GL 与短屏中文 Canvas 分别只有 3.41 和 4.25 fps，也均通关。实际触控时序影响选卡和开火，两场不可用于比较渲染性能。以上均为云端软件渲染，未使用真机或独立显卡。

~~~sh
python scripts/actors-battle.py --archive-boss --stage 300 --seed 14017 --route breach --renderer canvas2d --lang zh --width 320 --height 568 --chain --direct --capture-notices --out /tmp/actors-narrow
~~~

## 第十四轮 · 初次战斗的显存分配

8814169 在首次构造 HDR 帧缓冲前量好画布，首次仅分配当前画质需要的光晕层。浏览器测试覆盖初始 2 层、升至 4 层、旋转与缩放、降至 1 层、关闭、恢复 4 层及重复释放。S1 与 S300 各以 Worker 正常、被拒绝、后台恢复、GL 上下文丢失四种情况测试离线材质生成，均完成并释放。用诊断脚本记录的首个 draw 调用耗时仅供定位，正式启动数据另用无插桩的启动脚本。

~~~sh
python scripts/actors-viewport.py --frames 6 --out /tmp/actors-fbo
python scripts/actors-materials.py --modes worker,blocked,resume,restore --stages 1,300 --no-capture --out /tmp/actors-jobs
python scripts/actors-entry.py --views phone,tablet,rotated,desktop --phases immediate,warm --out /tmp/actors-entry
~~~

## 第十五轮 · 短竖屏镜头

320 × 568、中文、S300 的首领曾在出生后整段藏在血条里。6f4cbe7 按画布上沿、控件安全区和实际显示高度预留固定边界。整场镜头围绕城墙下沿等比调整，短屏示例比例 0.9173。主炮锚点、弹道、血条、触摸和鼠标用同一逆映射，不在首领出生的瞬间改变尺寸。软件 GL 先以宽视角生成街景，再进行动态镜头采样。Canvas 在原画面外续绘两侧金属框与指示灯。

同种子 14017、S300、320 × 568 连选实包复测，预警移至城墙左侧，首领和护卫进场时可见。用带固定高度占位顶栏的独立页另测短屏、凹口安全区、长屏、横屏，两个后端各 16 个定位点误差均低于 0.001 逻辑像素。在此基础上，合成无尽 W65 现场的离线实包复测，浏览器在画面宽度 25%、高度 53% 处按住。两条路径均解析为世界坐标 (45,372)，成功拦截。两场含截图和跨进程操作，不作为性能比较。

~~~sh
python scripts/actors-viewport.py --headers --frames 6 --out /tmp/actors-fit
python scripts/check-lanes.py --sample /tmp/w65.json --input touch --lang zh --width 320 --height 568 --renderer webgl2 --out /tmp/actors-touch
~~~

## 第十六轮 · 首场环境着色

软件渲染的街景已缓存颜色和深度，仍会为不变的天空、地面和建筑编译动态绘制程序。对其单独选用固定灯位和更短的材质计算。保留法线、金属与粗糙度贴图、朝向反射、立交桥阴影、章节路牌和水面钠灯光迹。实际移动光源与关节继续每帧更新。硬件沿用完整环境程序，两个版本共用明亮地表的桥下遮光。

10:47:44–10:49:42 UTC，两份 8814169 独立包仅环境程序不同。Linux Chromium 156.0.8078.79，4 CPU 配额，SwiftShader，回环单文件，种子 14017。每次重开浏览器，触屏与鼠标各六轮、每轮交换前后顺序，共 24 次。全部为 WebGL2，无脚本错误。

| CSS 视口 | 有效首屏中位 ms | 按下开战至首个战斗画面后下一帧中位 ms | 早期 RAF 中位 fps |
| --- | ---: | ---: | ---: |
| 375 × 812 | 580 → 626 | 1410 → 1170 | 16.48 → 17.87 |
| 1920 × 1080 | 698 → 578 | 1391 → 1212 | 16.10 → 15.58 |

12 对中 9 对进入战斗更快。新版有效首屏最慢 816 ms，但点击进入战斗仍可能超过 1 秒。等菜单渲染就绪三个采样帧再点击的 8 次补测中，点击延迟中位分别从 797 降至 547 ms、从 909 降至 797 ms。每组仅两次，作为预热线索。另开 8 次启用 EXT_disjoint_timer_query_webgl2 的诊断，专门观察前三个环境程序的首次调用。375 × 812 天空、地面和城市三者合计中位 402 → 169 ms，1440 × 900 为 437 → 272 ms。查询会扰动帧时，后组不纳入前组。

~~~sh
python scripts/actors-startup.py before=/tmp/actors-before/dist plate=dist --rounds 6 --out /tmp/actors-plate.json
python scripts/actors-startup.py before=/tmp/actors-before/dist plate=dist --warm --rounds 2 --out /tmp/actors-warm.json
python scripts/actors-entry.py --dist dist --views phone,desktop --phases immediate --queries --out /tmp/actors-pass
python scripts/actors-review.py --backend gl --stage 300 --scenes finale-charge,finale-charge-far --materials-ready --full-shaders --out /tmp/actors-full
~~~

`--full-shaders` 只在隔离浏览器中让能力检测选择硬件程序。底层仍是软件渲染，不能外推真机速度。

## 第十七轮 · 断桥、雾港和沉轨

三位首领在旧关仍沿用原有轮廓。新章末按实际战斗装置驱动造型。

- 8d7ca61 的断桥锚卫改用两套可摆动锚架。配对拦阻时看钢缆，单人追击时看抬起的锚尖。
- 6f69296 的雾灯蜂后用柔性翼梁与两盏悬灯。灯罩跟随隐匿状态闭合，飞行相位只由移动与悬停驱动。
- ac9dbee 的破轨重车以移动里程带动连杆和铡齿。过线后双烟囱前倾为炮管，炉门的三格光随冰电截停次数减少，破防后转冷色。轮齿接地、击退、冻结、不带前一帧坐标的读档分别检查。实尺 30 名敌人混战复核了位置和颜色，另用静态镜头检查齿槽和炮管倾转时机。

~~~sh
python scripts/actors-review.py --stage 270 --portrait --poses 4 --width 420 --scenes finale,finale-charge-pursuit --out /tmp/actors-anchor
python scripts/actors-review.py --stage 280 --portrait --poses 4 --width 420 --scenes finale,finale-charge --out /tmp/actors-light
python scripts/actors-review.py --stage 290 --portrait --poses 4 --width 420 --scenes finale,finale-charge,finale-charge-brake,finale-exposed --out /tmp/actors-ram
python scripts/actors-review.py --stage 290 --width 360 --materials-ready --scenes finale-charge-mix,finale-charge-far,entry --out /tmp/actors-ram-field
~~~

## 第十八轮 · 护送与折光

3cef9e4 为逆行抢修车添加车轴、车灯、转向、碰撞警告、焊接反馈，以及与巨蟹活动夹钳同步的挂钩。手瞄时激光与拖索同线，改为向路中弯曲。卡车不会进入敌军统计、伤害判定或自动瞄准。7a97c86 把挡住前线目标的手瞄增伤移到左下方。6f69296 使用晶翼、三瓣头冠区分两只蜂后。镜矿预瞄、侧翼回光、离体晶核和短时双束直接读取战斗状态，保留死亡瞬间的折射起点。

以下为当时独立副本，合成满配档和模拟触屏输入，开战用本地测试接口固定种子。在同样的防线初始值 163859 下均未失血，各胜一场、各击杀 913。实际点按时序与牌库不同。单场数据只核实交互路径，难度与性能另外评估。

| 关卡和种子 | 视口与渲染路径 | 游戏秒 | 实际结果 |
| --- | --- | ---: | --- |
| S310 31031 固守 | 中文 360 × 700 Canvas | 110.80 | 4 辆送达，主动解钩 2 次，拦撞 2 次 |
| S310 31031 固守试炼 | 英文 375 × 812 WebGL2 | 121.52 | 4 辆送达，主动解钩 3 次，修车 3 次，拦撞 5 次 |
| S320 32032 连锁试炼 | 中文 360 × 700 Canvas | 82.68 | 37 次折射命中、11 次增强、5 次多目标 |

合成战斗的选择、短时画面和种子保存在指定输出目录。后一条命令只使用前一场录得的状态，检查同一帧在两种画法上的区别。自动化每帧采集会影响吞吐量。

~~~sh
python scripts/actors-battle.py --stage 310 --seed 31031 --lang en --renderer webgl2 --width 375 --height 812 --route guard --chain --direct --archive-boss --watch-mission --trial --out /tmp/actors-escort
python scripts/actors-battle.py --stage 320 --seed 32032 --lang zh --renderer canvas2d --width 360 --height 700 --route arc --chain --direct --archive-boss --watch-mission --trial --out /tmp/actors-mine
python scripts/actors-review.py --stage 320 --seed 32032 --width 360 --materials-ready --recorded /tmp/actors-mine --scenes prism-echo,prism-free,prism-double --out /tmp/actors-crystal
~~~

## 第十九轮 · 首领识别

669d21e 按造型重新绘制 16 个静态 SVG。对同一种类出现在不同章节的情况，以关号和种类共同识别。只在调用时生成几何描述，最多保留 16 份。每个实例独占渐变编号，多个界面可同时挂载，不保留界面节点或额外渲染上下文。离线浏览器在 1248 和 360 像素视口同时检查 126、66、38、24 像素样张，逐一验证坐标边界与编号唯一性。第一版炮阵与沉轨均用了斜纹标志，最后把沉轨换成轮齿，并加强巨鲵下颚、巢母风扇和镜翼的外鳍。

~~~sh
python scripts/actors-portraits.py --out /tmp/actors-faces
~~~

## 第二十轮 · 浮雷、泄洪与空投

a21125c 的浮雷显示当前水流、目标方向和亮网。逆流时水迹反向，目标箭头一直指向接收网。第一版两网远看像同一根横杆，复查后给活动网补了下垂的交织钢索、反光和勾号。泄洪巨鲵的四肢、腮叶、口腔与双闸独立运动，警告由真实逆流倒计时驱动。捕获后只向本次实际受击对象放电，最多六处。

fabadf5 的载机巢母使用反向转动的双涵道、两组独立夹钳和腹舱。密集画面曾把舱体挡在士兵身后。现在保留全分辨率护盾或准星，接管后圆伞变为两片导引翼，锁定前用虚线，锁定后实线。检查了两台相机的 90 组位置和下降阶段。按舱体中心反算的落点全部位于可以接管的范围内。

独立包触屏试炼使用人工合成的满配档。浏览器为云端 Linux Chromium 156.0.8078.79 模拟屏幕。第一轮 320 × 568 测到第六波时，Playwright 在已执行触屏选卡后超时。测试脚本改为核对按钮中心前台元素后直接发送触屏事件，游戏未增加自动选卡。下列两场均不用超载，最终满墙，未见控制台错误。

| 场景 | 输入及画面 | 游戏秒 | 试炼实况 |
| --- | --- | ---: | --- |
| S330 固守 33048 | 中文 Canvas 320 × 568 | 98.87 | 浮雷 6/6 捕获，手动达标 6 次，逆流 3 次，电击命中 12 次，击杀 1654 |
| S340 破阵 34037 | 英文 Canvas 375 × 812 | 112.08 | 回收 7 次，引导命中 5 次，集群 2 次，击杀 913 |

S340 实包采样在替换专属巢母前进行。随后把捕获的装载、红伞、接管、蓝翼、锁定、落点、首领双舱等画面用 WebGL2 和 Canvas 两条路径重绘。两场实包与重绘分开保存。过程录像式采样会放大浏览器负担，不能据此估算真机帧率。

~~~sh
python scripts/actors-battle.py --stage 330 --seed 33048 --renderer canvas2d --lang zh --width 320 --height 568 --route guard --chain --direct --archive-boss --watch-mission --trial --out /tmp/actors-water
python scripts/actors-battle.py --stage 340 --seed 34037 --renderer canvas2d --lang en --width 375 --height 812 --route breach --chain --direct --archive-boss --watch-mission --trial --out /tmp/actors-air
python scripts/actors-review.py --stage 340 --seed 34037 --width 375 --materials-ready --recorded /tmp/actors-air --scenes pod-capture,pod-guided,pod-locked,queen-lift,queen-drop --out /tmp/actors-supply
~~~

## 第二十一轮 · 磁吊与列车交互

7d43df4 只连接真实相邻的废铁。五片全部连通时最多画四根连线，保留绕角连爆。第一轮三片聚拢后盖住磁极和手瞄进度。改成让磁极指示沿悬线让出重叠区域，同时保留实际可点位置和当前连片数量。道岔按本波车厢分配显示冲角或炮口，按住时显示切换环，选择后有勾号。联钩位置使用两辆实车的插值中点。只有连接状态的冲角与炮车可以在旋转时向后平滑运动，解钩后恢复通常的击退检查。

对照采样来自合成试炼的引擎实况。S350 种子 9049 包括无干预回收、三连片、手瞄和反极。S360 无干预种子 42 包括第 5 波蓄力、斜置转向、末波和断开，主动瞄准种子 9049 包括预选道岔、保持、选择与拆钩。360 和 320 宽的同状态重绘分别检查两条渲染路径。
