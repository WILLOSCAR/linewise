# Linewise 交互设计与选型记录

2026-12-13 · [PRD 对照与产品范围](linewise_studio_demo.md) · [运行与复测](../Apps/Studio/README.md) · [模型与数据边界](../Apps/Studio/vision/README.md)

## 以两次尝试之间的空档为单位

一个抱石者站在垫子边。手上有粉，下一轮很快要轮到他。他已经能在墙上指出大概位置，想解决的是“我漏看了哪个点”和“出手之前脚在哪里”。同伴可能只想看卡住的那两秒。下次来馆时，他们需要立刻找回自己改过的版本。

这些是从项目现有[现场研究](bouldering_field_research_v2.md)和本次任务推导出的使用假设。这次验证了界面和算法。还没有为这次改版开展新访谈或现场计时。

| 时机 | 默认行为 | 多做一次操作能得到什么 | 应避免的负担 |
| --- | --- | --- | --- |
| 到墙前 | 手机底部的拍摄和相册可直接触达，示例或上次的照片作为可操作主界面 | 拍摄或选图立即进入识别，照片可在本地模型准备期间解码 | 注册、填写身高和难度、等示例分析完、上传后再点一次分析 |
| 核对岩点 | 扫描时接收意图，出线后在原图上描边，标出推测起顶与目标 | 点想爬的点直接预演，也可按住跨点滑选。进入播放后，点本线岩点只看这个动作 | 记住颜色编号、同色时猜名字、离开原图修点 |
| 讨论卡点 | 先给一个可编辑的二维解法。脚下动作与手点同样可暂停 | 点动作剪影或阶段重看，侧看 3D 或点对比跳到不同姿势，调慢并循环 1–3 步 | 同时维护两条时间轴、把两种长度不同的解法强制同帧、播放就算一次尝试 |
| 落地后 | 记一次只新增一条待确认记录。笔记、修改、收藏持久化 | 点完攀或撤销，快捷笔记带上步号和手脚，钉住一个动作 | 猜测结果、每次都要打字、为播放另建历史 |
| 下次打开 | 恢复最近一张已保存的本人照片、线路和暂停位置，手动钉住优先 | 从“在攻”“已完攀”“收藏”找回相同照片的不同线路 | 重新识别、把同一张图上的全部尝试混在一起 |

按**应用内主动操作**计，拍摄或相册入口一次，点岩点开始播放一次。首选和非首选都可以两次完成。若先点色块挑线，再点播放，总数为三次。系统选图、快门、授权、等待和误识别修正单独计算。桌面实时相机另需按快门。未计为真人到馆完成时间。

### 同一面墙上的四种意图

| 此刻要做什么 | 一次手势 | 放弃和纠错 |
| --- | --- | --- |
| 知道要爬哪条 | 照片显示后就能点，以原图比例保留触点，等分割完成再匹配。候选出现后按住 260 ms 可滑选，松开播放 | 滑到空白松手取消。空白、遮挡、过远和没有可播放解法都不会触发无关线路。双指接管时清掉单指意图 |
| 还在犹豫 | 点色块保留播放或暂停状态，点线路名查看整墙。同色路线数量单独可点 | 完成过的线路从起步重播。已暂停的线保留进度，钉住优先 |
| 只想弄懂这一步 | 点本线岩点开局部特写，关闭后回原位置。三个阶段均可点按或拖动。每个阶段享有三分之一触控宽度，分别对应 0–16%、16–88%、88–100% 的动作时间 | 手指滑出左右边缘仍停在该步。发生指针取消回到原进度。拖动时免写存储，松手写入千分之一步的位置。左右键可微调 |
| 双手沾粉，想记个词 | 按住「我的 Beta」340 ms，滑到词上松手。提示自动关联步号、手脚和目标 | 滑出松手取消，存入后可撤销。轻点保留完整笔记。键盘向上键也能开快捷菜单 |

[Apple 手势指南](https://developer.apple.com/design/human-interface-guidelines/gestures)用于检查常规手势和替代入口。[OwnClimb](https://apps.apple.com/us/app/ownclimb/id1490750117) 与 [Sprai](https://apps.apple.com/us/app/sprai-spraywall-climbing/id6770562110) 展示了从训练墙照片开始识别岩点的用法。这里将用户的选择提前到模型运行期间。首图到达后不强制进入编辑器。原图坐标随尺寸、方向和缩放映射。检测到结果时保留手指下的点，避免切换到另一张已经放大的画面。锁定标记使用归一化的照片坐标。视口改变时用容器尺寸和照片宽高比重新计算两侧或上下的留白。只记触点占屏幕的比例会让标记在转屏时飘到另一个岩点。

参考 [Floating UI 的尺寸约束](https://floating-ui.com/docs/size)，特写根据墙面可用区域切换横排、竖排或紧凑模式。小屏优先留出手脚轨迹和关闭按钮。按压时的内容反馈与最终执行分开。单点需要给双击放大保留 220 ms，先显示局部轮廓和动作名称，再提交选择。性能检查区分触点反馈、播放头推进和浏览器合成时刻。受控输入到反馈的测量不代表真实用户的 [INP](https://web.dev/articles/inp)。

## 参考了什么

| 问题 | 参考 | 具体落点与取舍 |
| --- | --- | --- |
| 实墙和手机如何互相对照 | [Stōkt](https://www.getstokt.com/)、[BoulderBot](https://www.boulderbot.io/)、[Purrweb 的岩点标记稿](https://dribbble.com/shots/25863601-Bouldering-Route-Marker-Mobile-iOS-App) | 在照片原位保留颜色和轮廓，用局部蒙版恢复选中岩点的真实纹理。一个点同时可以作起点、换手目标或换脚目标，点开直接跳到相应动作 |
| 怎样把长轨迹拆成易读的片段 | [Strava Flyover](https://support.strava.com/en-us/articles/15401641-flyover)、[Onform 分析工具](https://support.onform.com/article/153-user-guide-onform-video-analysis-app) | 路线总览与跟随可切换，手动缩放即交还镜头。比较时按共同的手脚落点对齐，保持原动作与真实尝试各自独立 |
| 有哪些可复用的抱石项目 | [YOLO Bouldering](https://github.com/FutoRicky/yolo_bouldering)、[Bouldering Beta Generator](https://github.com/ZhizhenChen/Bouldering-Beta-Generator) | 检测、分线、接触序列和姿态解算使用可分别核对的数据，保留现有小模型、本地轮廓和可撤销编排。未引入这些项目的权重、界面或服务 |
| UI 原语和交互密度 | [Radix Slider](https://www.radix-ui.com/primitives/docs/components/slider)、[shadcn Drawer](https://ui.shadcn.com/docs/components/base/drawer)、[Magic UI Animated Beam](https://magicui.design/docs/components/animated-beam)、[Aceternity Compare](https://ui.aceternity.com/components/compare) | 用原生范围控件承接拖动、键盘和读屏，绘制动作刻度与悬停剪影。原生对话框在手机贴底。线段沿真实接触点绘制。两种身体姿势共享坐标，允许单看任一层 |
| 谁负责时序 | [Motion](https://motion.dev/docs/animate)、[GSAP Timeline](https://gsap.com/docs/v3/GSAP/Timeline/)、[Rive](https://rive.app/docs/runtimes/web/web-js)、[Lottie Web](https://github.com/airbnb/lottie-web) | 采用 Motion 的 mini 入口做面板、特写和步骤提示过渡。用户能任意改动岩点和时间，因此帧位置来自可逆的动作时间线。暂停、倒退和导出都能直接求得同一姿势 |
| 骨骼与轨迹渲染 | [Three.js CCDIKSolver](https://threejs.org/docs/pages/CCDIKSolver.html) 和 [IK 示例](https://threejs.org/examples/webgl_animation_skinning_ik.html)、[React Three Fiber](https://r3f.docs.pmnd.rs/getting-started/introduction)、[PixiJS Graphics](https://pixijs.com/8.x/guides/components/scene-objects/graphics)、[D3 曲线](https://d3js.org/d3-shape/curve) | 一张照片缺少深度，采用 2D 关节约束。Canvas 画实时演示和视频，SVG 画剪影、特写与点选地图。移髋、转肩、弧线和支点可见性分别求解 |
| 指尖操作和定位 | [use-gesture](https://use-gesture.netlify.app/docs/gestures/)、[Panzoom](https://github.com/timmywil/panzoom)、[Embla 案例](https://www.embla-carousel.com/examples/predefined/)、[Floating UI 虚拟锚点](https://floating-ui.com/docs/virtual-elements) | 复用 Floating UI 处理弹层翻转和防越界。手势共享相同的画面到墙面变换，双指接管时取消单点编辑。动作条采用原生横向滚动和吸附，减少一套手势仲裁逻辑 |

## 一次性原型和集成决策

在正式接入前，取一张真实墙图和已求解的 13 点线路，在同一屏比较三组样式。分别是 Barlow Condensed 斜体配原生轨迹与吸附，Space Grotesk 配 D3 虚线与 Embla，Oswald 配遮罩与 D3 实线。每组在 Chrome 和 WebKit 各测三处近边界锚点、一个真实落点和一次横向导航。30 项检查均通过。这个实验验证定位与手势可行性，未测用户偏好。正式版的测试独立运行，不用原型数据。

同一份 esbuild 配置对独立导入做压缩测量，将入口挂在 window 上以防被消除。表中为 JS 字节，未叠加到应用体积，也不代表各库的通用包体大小。

| 试验入口 | 最小化 | gzip | 采用情况 |
| --- | ---: | ---: | --- |
| motion/mini 的 animate | 8,599 | 3,304 | 采用。原生动画可中断，也可跳过 |
| motion 的 animate、stagger、spring | 80,420 | 30,656 | 动作时间受各步时长与支点约束，无需另外一套弹簧时间线 |
| @floating-ui/dom 的 computePosition、flip、shift、offset | 14,031 | 5,669 | 采用。目标位于 Canvas 内，与 DOM 元素没有一对一关系 |
| d3-shape 的 line、curveCatmullRom | 18,399 | 3,878 | 轨迹只需要在两个真实岩点间精确分段并逐步绘制，保留 Canvas 三次曲线 |
| embla-carousel | 18,313 | 7,628 | 步骤只需单轴吸附和定位，采用原生滚动 |

[Barlow Condensed 700 Italic](https://fontsource.org/fonts/barlow-condensed) 的 Latin WOFF2 文件为 23,796 字节，另两份分别为 22,288 和 28,488 字节。选它的依据是小宽度里两位步号、斜体字标和中文动作标题仍能分清层次。中文字交给设备字库。照片与关节承担主要视觉信息，黄绿用于当前操作和骨盆参考，冷蓝用于备选 B，线路跟随馆内颜色，橙色断线保留估计跨度不足的证据。用户选择减少动态效果时跳过界面过渡和自动描线，显式要求播放的预演仍能使用。

## 从原型到手机工作台

**先给地图和动作，按需给工具。** 手机底部固定「读线」和「线路库」两个位置。「相册」「拍摄」是立即执行的动作，界面用图标和填色分开。读线页内的「动作预演」「编辑岩点」「我的 Beta」共享照片、当前线和播放头。调整身材、补全线路、导出和 3D 分别在需要时打开。横屏小手机把画面和控件左右排列。返回时先收起浮层，再回到上层，松手取消和 Esc 都有路径。浏览器历史只存临时层深度，不写照片或笔记。依据可查 [Apple Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) 和 [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)。

长列表返回时保留筛选和滚动位置。从线路库选照片时，在浏览器支持的情况下用 [View Transitions](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API/Using) 把同一张墙的缩略图展开到画布。换照片不交叠用户的前后两张图。同墙切线才保留一张短时过渡帧。会话内的手动取景存照片坐标和相对比例，旋转屏幕后仍从该位置取景。3D 角度和网格另存。刷新后从已保存的记录恢复线路和步数。用户手动钉住的步骤优先。

**触摸优先级。** 参考 [Vaul 的拖动实验](https://emilkowal.ski/ui/building-a-drawer-component)与 [PhotoSwipe 的点击分工](https://photoswipe.com/click-and-tap-actions/)。抽屉由原生 dialog 管焦点和模态，只在顶部把手和标题区接收下拉，其余内容保持系统滚动。上拉有阻力，短拉松手回弹，快速下甩可关闭。照片上双指缩放接管未完成的单指操作，缩放中心跟手，双击可在触点放大或复位。编辑时长按出局部放大镜，滑到目标再松手。换点、调髋、拖动照片和拉抽屉各有独立命中区域。

### 视觉与运动规范

[全局色板](../Apps/Studio/src/style.css)、[组件和安全区](../Apps/Studio/src/interactions.css)、[时间参数](../Apps/Studio/src/kinetics.ts)共用同一套语义。底色 `#0d1011`、面板 `#181c1f`，主操作 `#c5fb5e`，保留支点 `#6ceaff`。文字、图例、线型同时提示状态，避免只靠颜色辨认。间隔以 4 px 为基本单位，控件、托盘与抽屉圆角分别为 12、18、24 px。上方流动内容和底部导航各自避开系统安全区。

| 节奏 | 时长 | 为什么这样分 |
| --- | ---: | --- |
| 按下与短提示 | 140 / 180 ms | 立即响应。手势直接更新取景，不等按钮动画完成 |
| 面板切换与收起 | 250 / 190 ms | 打开稍慢以说明来源，退出更快以交还焦点 |
| 放大、照片展开、抽屉 | 310 / 325 / 330 ms | 抽屉采用 [Motion spring](https://motion.dev/docs/spring) 的轻回弹。取景不越过目标 |
| 同墙切线、首次描线、主动重绘 | 540 / 820 / 1,530 ms | 按路径顺序显现，重绘给读线留更多时间。触摸与播放可以中断 |
| 身体运动 | 各步时长可改 | 移重、换点、落稳都从同一播放时钟求值，进度条、目标、提示、三维相机和导出对齐 |

减少动态效果时跳过弹簧、自动描线、共享过渡和惯性动画。用户仍可主动逐步、播放或查看 3D。高像素比画布限制实际绘制尺寸。浏览器禁用 WebGL 时改用相同骨骼和相机的可旋转线框。

### 追加选型验证

取相同手势在 Chrome、WebKit 分别试拖 97 px，两端均收到 13 个采样，释放速度的报告差异较大。正式版直接按最近的指针位置和时间计算释放速度，避免设备对最后一个事件的差异影响关闭。保留 [Pointer Events](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events) 和原生指针捕获处理编辑、取消和多指切换，实测可打断正在回弹的抽屉。下表是本次独立入口的 gzip 字节数，不能与应用总包相比。

| 验证入口 | gzip 字节 | 决定 |
| --- | ---: | --- |
| Motion mini 与 spring | 4,964 | 两者均用。短提示用原生动画，取景和抽屉复用预采样曲线 |
| use-gesture 的 DragGesture / Gesture | 6,970 / 8,957 | 实测拖动后保留已有的画布手势仲裁 |
| [egjs Axes](https://naver.github.io/egjs-axes/) 与 PhotoSwipe | 13,204 / 17,296 | 借鉴减速、双击和局部放大，不新增查看器 |
| [OGL](https://github.com/oframe/ogl) 与 [Three.js](https://threejs.org/docs/pages/WebGLRenderer.html) 的简单立体几何场景 | 16,114 / 143,891 | 选 OGL，保留网格、变换和着色器。无需导入外部人物模型或 3D 文件 |

**为什么加入空间预演。** 从正面很难区分前臂和躯干在投影中的重合。参考 [model-viewer 的相机案例](https://modelviewer.dev/examples/stagingandcameras/)，三维视角放在当前动作旁边。拖动可侧看，提供正面、左右和自动环绕，回到照片时保留同一时刻。画面沿用识别轮廓挤出的岩点，身体、阴影、目标和轨迹随视角一起变化。角度只改观察方向，无法恢复墙面倾角和真实人体深度。导出时保留「深度示意」。

[空间求解](../Apps/Studio/src/space.ts)复用二维的已求解末端，把照片当作平面，沿时间提前调整肩髋与墙的距离。每步 16 个分段，在肘膝可选圆上对 24 个方向比较相邻位移、参考姿势和躯干、头部避让代价。整段求解后缓存弯曲轨迹，暂停和反向拖动不会依赖上一帧的状态。达不到的接触继续保留差距。实际身体的受力、柔韧性、抓握和墙面深度需要另外的输入。

### 可读性和键盘

依据 [W3C Label in Name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html) 和[主内容区域规范](https://www.w3.org/WAI/ARIA/apg/practices/landmark-regions/)，名称先读出当前步号、倍速或「3D」，再说明动作。缩略图还会读出手脚、姿势差异、是否钉住和有无笔记。主内容区域随读线页和线路库切换。键盘打开空间预演后焦点进入抽屉，关闭时回到原按钮。[测试程序](../Apps/Studio/tests/accessibility.py)可选接入 [axe-core](https://github.com/dequelabs/axe-core)，不在用户页面中加载扫描器。自动扫描的覆盖范围有限，尚需真人用 VoiceOver 操作密集墙和拖动手脚。

## 操作和证据如何对应

- [指点播放](../Apps/Studio/tests/point_play.py)、[滑选与中断](../Apps/Studio/tests/wall_intent.py)、[邻近点修正](../Apps/Studio/tests/nearby.py)和[切换状态](../Apps/Studio/tests/switching.py)分别从相册重读、改变浏览器视口、取消手势并检查实际启动的线路和步数。
- [反馈计时](../Apps/Studio/tests/feedback.py)、[单步特写](../Apps/Studio/tests/detail.py)、[阶段拖动](../Apps/Studio/tests/phase_drag.py)和[速记](../Apps/Studio/tests/quick_cue.py)检查滑动期间画布是否变化、松手是否跳步、笔记是否写到正确线路、刷新是否恢复以及实爬计数是否被误改。
- [异机回看](../Apps/Studio/tests/transfer.py)覆盖从手机布局转到另一浏览器的桌面布局。照片和动作写入 IndexedDB 成功后，在显示「已保存」的同一次渲染中写入上次打开的岩墙和进度。此前将它留到下一帧后执行，看到星标就刷新可能会打开示例，用户还要从库里选一次。拖动中不写进度，播放只在换步时写，主动暂停保留步内位置。
- [首屏和恢复](../Apps/Studio/tests/experience.py) 在本机临时服务暂停发送模型资源。应用先出现，再通过实际文件选择事件输入照片，检查前后没有多余确认页。覆盖 320 × 667、390 × 844 和 1280 × 800 的 Chrome 与 WebKit，含触屏、减少动态效果、恢复第 3 步与 0.5 倍速。
- [地图和收藏](../Apps/Studio/tests/collection.py) 从导入的真实照片取得一个成形的轮廓，在它的屏幕位置触发点击。再记一条带步号的笔记、另存 B、只在 B 记录尝试，切回 A 检查收藏、记录和刷新结果。
- [自选线路](../Apps/Studio/tests/guided.py)和[局部描边](../Apps/Studio/tests/retouch.py) 在原图尝试补点，验证候选可取消、用户的接触位置不漂移、撤销不被迟到的推理覆盖。[实拍漏点实验](../Apps/Studio/vision/audit_taps.py)另测轮廓质量。
- [画面校准](../Apps/Studio/tests/framing.py) 验证透视框选、保留原图和身高记忆的退出。局部照片继承的是可见范围，在同一个 500 cm 的测试场景得到 279 或 280 cm，不会沿用整张照片的高。
- [先出哪只手](../Apps/Studio/tests/lead.py) 验证一键切换先手、叠加 A/B 和另存再开。使用相同算法的两条完全重合的轨迹不会假装成两种解法。
- [回放](../Apps/Studio/tests/playback.py) 同时观察 Canvas 重绘和播放头推进。它单独测量浏览器绘制回调。[导出](../Apps/Studio/tests/highlights.py) 在浏览器内生成视频，再解码核对像素尺寸和选择的片段长度。
- [分割与动作评测](../Apps/Studio/vision/README.md) 分开记录自动掩膜、参考线路、手动辅助和预演几何。整墙照片里的每个点、每条候选、每一步动作不是独立的真人到馆样本。

- [返回和多层浮窗](../Apps/Studio/tests/navigation.py)、[照片展开和滚动位置](../Apps/Studio/tests/shelf.py)、[触屏手势](../Apps/Studio/tests/touch.py)和[横竖屏](../Apps/Studio/tests/responsive.py)覆盖短拉回弹、长拉关闭、捏合接管、共享过渡、连按、旋转和模拟安全区。
- [空间预演](../Apps/Studio/tests/orbit.py)和[完整导出](../Apps/Studio/tests/spatial_movie.py)在真实浏览器中切换视角、调速、保持播放位置、测试线框并解码实际生成的视频。
- [画面取景](../Apps/Studio/vision/audit-framing.mjs)、[空间姿势](../Apps/Studio/vision/audit-space.mjs)、[标记稳定性](../Apps/Studio/tests/labels.py)、[主线程绘制](../Apps/Studio/tests/motion_quality.py)和 [Chrome 合成事件](../Apps/Studio/tests/compositor.py)分别检查画面边缘、接触偏差、跟随时的抖动和真实播放期间的帧间隔。结果见[实测记录](linewise_demo_acceptance.md)。
