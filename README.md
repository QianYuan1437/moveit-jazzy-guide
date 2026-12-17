# MoveIt 2 学习手册

从 Panda 模拟运动规划开始学习 MoveIt 2。首页可以切换 Ubuntu 22.04 / ROS 2 Humble 和 Ubuntu 24.04 / ROS 2 Jazzy。初次访问默认 Jazzy，后续记住上次选择。两个版本分别保存进度，首页的「继续学习」跳到第一个尚未完成的章节。

[在线课程](https://qianyuan1437.github.io/moveit-jazzy-guide/)包含七章。每章有操作、预期结果和验收，涵盖环境检查、RViz、碰撞检测、C++ 接口、Setup Assistant、源码构建和综合实验。

- `docs/examples/scene_probe.py` 演示通过 MoveIt 服务施加和移除一个碰撞盒，并检查同一关节状态。
- `docs/examples/jazzy_panda_lab/` 可复制到 colcon 工作区编译。两版共用包名，Humble 下使用旧版 MoveGroupInterface 头文件和轨迹字段。
- `docs/assets/moveit/` 的截图来自课程所引用的 MoveIt 官方教程版本，目录中附 BSD 3-Clause 许可。

## Notebook

[18 节逐行练习](https://qianyuan1437.github.io/moveit-jazzy-guide/?ros=humble#notebooks)与七章阅读手册互相链接。全套 3,000 个代码格，每格一行命令。每行前有独立的中文讲解，解释调用来源、参数、单位和预期结果。网页预览默认展开答案，勾选「先自己预测」后可逐格揭晓。在本机用 Shift + Enter 运行，核对实际输出后再做章末实验。GitHub Pages 提供只读网页与下载，本机 JupyterLab 负责运行和保存。Notebook 目前针对 Ubuntu 22.04、ROS 2 Humble 和 Python 3.10。

| 阶段 | 实践目标 |
| --- | --- |
| 00–01 | 操作交互曲线，确认内核与包来源 |
| 02–05 | 读 URDF、SRDF 和 ROS 图，验证正解、逆解及不可达目标 |
| 06–08 | 逐字段构造规划请求，检查笛卡尔完成率与路径约束 |
| 09–13 | 操作场景和附着物，对照 OMPL、CHOMP、Pilz，分步执行 Action 并比较时间戳 |
| 14–17 | 构建 C++ 节点、差分雅可比、MuJoCo 位置核对和三段绕行实验 |

**已经配置本机环境**时，使用 `bash ~/MoveIt/start.sh` 启动。服务正在运行时可用 `jupyter server list` 查看登录地址。先在浏览器登录，再从章节选择「本机运行」。请勿分享带令牌的链接。

**在新电脑上配置**时，先按第一章准备 Humble、Panda 演示包、控制器、colcon 和 C++ 构建工具。自动避障需要 libjsoncpp-dev、ros-humble-moveit-planners-ompl 和 ros-humble-moveit-kinematics。激活已有的 Python 3.10 Conda 环境，在仓库根目录运行以下命令。以下示例假定新目录 `~/MoveIt` 尚不存在。

```bash
source /opt/ros/humble/setup.bash
python -m pip install 'notebook>=7,<8' ipykernel numpy scipy matplotlib pandas mujoco PyYAML lark ipympl ipywidgets 'anywidget>=0.11,<1'
python -m ipykernel install --sys-prefix --name moveit-mujoco --display-name 'Python (mujoco + MoveIt)'
mkdir -p ~/MoveIt/src
cp -n docs/notebooks/*.ipynb docs/notebooks/panda-view.html docs/notebooks/panda-live.js ~/MoveIt/
cp -rn docs/examples/jazzy_panda_lab docs/examples/panda_replan ~/MoveIt/src/
cd ~/MoveIt
colcon build --symlink-install --packages-select jazzy_panda_lab panda_replan --cmake-args -DPython3_EXECUTABLE=/usr/bin/python3
```

在同一环境下，每次从 Ubuntu 终端启动服务前加载这两层 ROS 环境。使用 `jupyter notebook` 打印的本机链接登录。

```bash
cd ~/MoveIt
source /opt/ros/humble/setup.bash
source install/local_setup.bash
export ROS_LOCALHOST_ONLY=1
python -m notebook --no-browser --ip=127.0.0.1 --port=8888 --ServerApp.port_retries=0
```

### 三维观察

18 章共 26 个三维视图。先试试[旋转法兰和手爪坐标系](https://qianyuan1437.github.io/moveit-jazzy-guide/notebooks/04-fk.html#scene-frames)、[观察两个笛卡尔路点](https://qianyuan1437.github.io/moveit-jazzy-guide/notebooks/07-cartesian.html#scene-cart)和[对照三段绕行](https://qianyuan1437.github.io/moveit-jazzy-guide/notebooks/17-detour.html#scene-detour)。拖动画面旋转，滚轮或双指缩放。红、绿、蓝分别代表 X、Y、Z，紫色标出选中的关节轴。坐标读数跟踪 `panda_hand` 原点。

- 网页直接显示一轮 Humble 练习的样例。点击「路径特写」单独查看手爪路径，网格标注每格的毫米数。点击「斜视」回到整机。
- 在三维图上方点「联动练习」，拖动七个关节可查看手爪位置和四元数。拖动 X、Y、Z 时，系统保持朝向，用 LM 迭代求几何逆解。橙色为目标，蓝色为当前手爪。未收敛时保留上一次的姿态。点「章节实验」返回原数据。
- 本机从第一格运行到控件出现，之后无需重跑。第 00 章的两只滑块还会更新回放曲线。第 04、05 章请先进入联动练习，完成观察后再释放 ROS 资源。服务可用时，Python 同时调用 MoveIt 正解和带碰撞检查的逆解，状态栏会显示 MoveIt 的返回值。第 16 章用 MuJoCo 重新计算手爪位置。
- 例如第 04 章可以读取 `live_frames.state['q']`、`live_frames.state['xyz']`、`live_frames.state['ik']` 和 `live_frames.report`。尝试在新格中运行 `live_frames.command = [0.3, -0.785, 0, -2.356, 0, 1.571, 0.785]`，让 Python 驱动滑块。角度用弧度，位置用米，画面用毫米。每个视图有独立的控件名，写在对应的显示格中。
- 网页在浏览器计算几何解。本机控件会在滑动时合并连续事件，松手后保留最终值。状态栏显示「Python 已同步」后再读变量。「联动练习」不会改写原始反馈或触发路径规划。请切换到「自动避障」使用独立场景规划。原有代码格中的表格与打印值仍保留执行时的结果。
- 有规划轨迹时，前后按钮跳到采样点，播放按返回时间在相邻关节位置之间做线性插值。两端构型之间的示意过渡不包含规划或碰撞检验。实际状态以本章的反馈和校验结果为准。
- 单独下载 Notebook 时，将 [panda-view.html](https://qianyuan1437.github.io/moveit-jazzy-guide/notebooks/panda-view.html) 和 [panda-live.js](https://qianyuan1437.github.io/moveit-jazzy-guide/notebooks/panda-live.js) 一起保存到课程目录，并将该目录作为 Jupyter 服务根目录。全部章节共用这两个文件。浏览器无法使用 WebGL 2 时显示三维骨架。

### 拖动目标，自动避障

[直接试用第 17 章](https://qianyuan1437.github.io/moveit-jazzy-guide/notebooks/17-detour.html?practice=plan#scene-detour)。第 06–13、16、17 章共 15 个视图提供「自动避障」。在 Jupyter 里运行到对应的控件即可。请使用最新的 Notebook、panda-view.html 和 panda-live.js。

1. 拖动蓝色圆点设定固定朝向的手爪目标，拖动橙色方块移动障碍物。通过 XY、XZ 或 YZ 平面控制拖动方向，也可以直接调整毫米滑块和盒子边长。
2. 点击「阻挡直连」再点「接触姿态」。直连是七关节角的线性插值，红色虚线表示其手爪路径受阻。绿色曲线表示规划得到的手爪路径。碰撞检查覆盖机器人各连杆，手爪路径与盒子错开也可能发生接触。
3. 点击「挡住目标」检查失败状态。再点「移开盒子」，拖动回放条比较结果。「本章终点」可载入原轨迹的末端位姿。默认实验从本章起点转动 J1，使用一个独立方盒，保持规划目标朝向，不继承原实验的附着物和约束。
4. 在第 17 章的第二个视图，可读 `live_detour.query` 和 `live_detour.route`。比较两个字典的 `id` 确认同一次请求，检查 `status` 后再读取 `q` 和 `t`。拖动过程中会合并请求并丢弃旧结果。失败时清除回放。

**本机**使用独立的 [C++ 规划器](docs/examples/panda_replan/src/scene_planner.cpp)，通过标准输入输出与内核通信。第一次使用时加载 Panda，后续复用模型，每次重建规划场景。KDL 计算逆解，MoveIt 检查起点、目标和关节直连，OMPL RRTConnect 搜索路径。时间参数化后逐段插入采样点复核。若发现遗漏的碰撞，丢弃候选并重新采样，最多三次。程序只返回数据，不连接控制器。内核退出时子进程随管道关闭而退出。

**网页**在浏览器中直接规划，以连杆中心线和扩大的盒子近似碰撞，仅作教学展示，忽略自碰撞。浏览器和本机都只作离散检查，不保证采样点之间连续无碰撞。请勿将回放结果直接用于真机。

在仓库根目录执行 `python scripts/test_replan.py` 可以复测同一进程内的连续场景切换。先加载 ROS 和工作区环境，若安装路径不同，可将 scene_planner 的完整路径作为第一个参数传入。

### 第一次运行时怎样看结果

1. 格号按章节固定编号。例如[第 06 章第 67 格](https://qianyuan1437.github.io/moveit-jazzy-guide/notebooks/06-joint-plan.html#cell-67)解释怎样给第一关节设置名称。Jupyter 左侧的执行次数随运行顺序变化。
2. 赋值之后，结果留在当前内核。想查看对象时，可以在下一格直接写变量名。断言通过时没有额外输出，失败时会显示 AssertionError。
3. 规划时长、轨迹点数和逆解可能随配置和随机采样改变。重点对照单位、返回码和验收条件。例如[第 07 章](https://qianyuan1437.github.io/moveit-jazzy-guide/notebooks/07-cartesian.html)需要同时核对 error_code 和 fraction。
4. 切换模拟章节前先运行「释放本章的 ROS 资源」。如果只是在网页上阅读，可以从目录直接跳至感兴趣的小节。

### 直接使用 ROS 2 和 MoveIt 接口

18 份 Notebook 都可以单独打开，从首格顺序运行。第 00 章用 ipywidgets、NumPy 和 pandas 画速度曲线，用 IPython 自带的 `%whos` 查看变量。第 01 章核对 Python 和 rclpy 的来源。第 02 章从官方 ROS 包索引找到 Panda 模型。其余章节把启动、请求、响应和清理都展开在本章内，无需下载课程自定义 Python 模块。

**一次只启动一个模拟实验。** 第 03–17 章从已安装的 `moveit_resources_panda_moveit_config` 读取官方 demo.launch.py，用 LaunchService 启动不带 RViz 的 mock_components 演示，在本机域 167 中运行。Humble 版为 move_group 预加载 ROS 安装目录内的控制器插件，避免进程退出时卸载早于回调对象销毁。模拟结束或中途退出时，按顺序运行「释放本章的 ROS 资源」。若初始化中断，只清理已创建的对象。网页手册另行启动的 RViz 使用域 42。

| 学习目标 | 直接调用的接口 |
| --- | --- |
| 关节反馈、正逆解 | JointState、GetPositionFK、GetPositionIK |
| 规划、插值和约束 | GetMotionPlan、GetCartesianPath、GetStateValidity |
| 场景、碰撞和附着 | ApplyPlanningScene、GetPlanningScene、AttachedCollisionObject |
| 规划与模拟执行 | ActionClient、MoveGroup、ExecuteTrajectory |
| 校验 | NumPy 中心差分、MuJoCo mj_forward、逐点状态检查 |

第 14 章还需要同一工作区下的 `src/jazzy_panda_lab`。它直接构建 C++ 示例，把参数文件传给编译出的 plan_panda 可执行文件。第 16 章只用 MuJoCo 核对运动学，模型内的占位惯量不能用于动力学。第 17 章比较避障前后的手爪曲线，不执行轨迹。

参阅 MoveIt Humble 的[运动规划接口](https://moveit.picknik.ai/humble/doc/examples/move_group_interface/move_group_interface_tutorial.html)、[场景增量和附着物](https://moveit.picknik.ai/humble/doc/examples/planning_scene_ros_api/planning_scene_ros_api_tutorial.html)与 [Pilz 规划器](https://moveit.picknik.ai/humble/doc/examples/pilz_industrial_motion_planner/pilz_industrial_motion_planner.html)。

修改课程时编辑 `docs/notebooks/*.ipynb`，清除运行输出，再在安装了 Pygments 和 nbformat 的 Python 环境执行 `python scripts/render_notebooks.py`。每个代码格的前一格须为 Markdown，元数据 `explanation_for` 指向对应代码格的 ID。脚本会检查编号、讲解与代码的对应关系、单行语法和输出，再生成目录和静态网页。个人练习请保留在仓库外。

三维视图的源码位于 `lab-src/viewer.js`、`lab-src/live.js` 和 `lab-src/viewer.html`，anywidget 通信模块位于 `docs/notebooks/panda-live.js`，章节映射在 `lab-src/lessons.json`。运行 `npm ci` 和 `npm run build:viewer`，将 Three.js、Panda 网格与许可打包到同一 HTML 文件。模型复用仓库中的 IK-Show 资源，手爪原点按本课 URDF 设置。要更新网页样例，先用 nbclient 执行整套课程，保留 widget 元数据，将结果保存到仓库外的独立目录，再运行 `python scripts/capture_scenes.py /path/to/executed docs/notebooks/scenes.json`，核对导出的样例字段后重新生成网页。

## 机械臂实验室

[打开实验室](https://qianyuan1437.github.io/moveit-jazzy-guide/lab/)。Panda 与珞石 xMate SR3-C 的 GLB、关节参数和运动学代码来自 IK-Show，许可证与固定版本见 `docs/lab/credits.html`。课程首页嵌入同一个实验室，各章也可直接打开对应实验模式。

浏览器可运行关节正运动学、末端逆运动学、盒子避障和轨迹回放，并可重放本机 MoveIt 生成的 Panda 轨迹。浏览器避障使用连杆中心线和扩张盒的近似检查。关节轨迹可导入或导出 JSON。

修改 `lab-src/` 后执行 `npm ci` 和 `npm run build:lab`，将重新生成的 `docs/lab/lab.bundle.js` 与源码一起提交。GitHub Pages 直接从 `docs/` 提供静态文件。

## 本地预览

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory docs
```

打开 [Humble](http://127.0.0.1:8765/?ros=humble) 或 [Jazzy](http://127.0.0.1:8765/?ros=jazzy)。课程进度保存在当前浏览器中，本地预览和 GitHub Pages 各自独立。

如果 WSL 已在 `~/Code/ws_panda_lab_humble/panda.bash` 配置了独立的 Panda 环境，可打开[本机练习](http://127.0.0.1:8765/?ros=humble&local=1#rviz-bringup)。这个入口将演示命令中的环境加载脚本切换为该文件。普通 apt 安装使用标准 Humble 入口即可。

## GitHub Pages

将仓库推送到 GitHub。在仓库的 **Settings → Pages** 中选择 **Deploy from a branch**，分支为 `main`，目录为 `/docs`。保存后通过 **Visit site** 查看部署地址。
