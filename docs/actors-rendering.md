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
