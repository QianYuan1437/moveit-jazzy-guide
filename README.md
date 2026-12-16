# MoveIt 2 学习手册

从 Panda 模拟运动规划开始学习 MoveIt 2。首页可以切换 Ubuntu 22.04 / ROS 2 Humble 和 Ubuntu 24.04 / ROS 2 Jazzy。初次访问默认 Jazzy，后续记住上次选择。两个版本分别保存进度，首页的「继续学习」跳到第一个尚未完成的章节。

[在线课程](https://qianyuan1437.github.io/moveit-jazzy-guide/)包含七章。每章有操作、预期结果和验收，涵盖环境检查、RViz、碰撞检测、C++ 接口、Setup Assistant、源码构建和综合实验。

- `docs/examples/scene_probe.py` 演示通过 MoveIt 服务施加和移除一个碰撞盒，并检查同一关节状态。
- `docs/examples/jazzy_panda_lab/` 可复制到 colcon 工作区编译。两版共用包名，Humble 下使用旧版 MoveGroupInterface 头文件和轨迹字段。
- `docs/assets/moveit/` 的截图来自课程所引用的 MoveIt 官方教程版本，目录中附 BSD 3-Clause 许可。

## Notebook

[七章网页预览](https://qianyuan1437.github.io/moveit-jazzy-guide/?ros=humble#notebooks)包含内核检查、轨迹规划、场景碰撞、C++ 接口、机器人配置、工作区构建和 MuJoCo 正运动学复核。GitHub Pages 提供只读网页与下载，本机 Jupyter 负责运行和保存。Notebook 目前针对 Ubuntu 22.04、ROS 2 Humble 和 Python 3.10。

**已经配置本机环境**时，使用 `bash ~/MoveIt/start.sh` 启动。服务正在运行时可用 `jupyter server list` 查看登录地址。先在浏览器登录，再从章节选择「本机运行」。请勿分享带令牌的链接。

**在新电脑上配置**时，先按第一章准备 Humble、Panda 演示包、控制器、colcon 和 C++ 构建工具。激活已有的 Python 3.10 Conda 环境，在仓库根目录运行以下命令。以下示例假定新目录 `~/MoveIt` 尚不存在。

```bash
source /opt/ros/humble/setup.bash
python -m pip install 'notebook>=7,<8' ipykernel numpy matplotlib mujoco PyYAML lark
python -m ipykernel install --sys-prefix --name moveit-mujoco --display-name 'MoveIt · mujoco (ROS 2 Humble)'
mkdir -p ~/MoveIt/src
cp -n docs/notebooks/*.ipynb docs/notebooks/*.py ~/MoveIt/
cp -rn docs/examples/jazzy_panda_lab ~/MoveIt/src/
cd ~/MoveIt
colcon build --symlink-install --packages-select jazzy_panda_lab --cmake-args -DPython3_EXECUTABLE=/usr/bin/python3
```

在同一环境下，每次从 Ubuntu 终端启动服务前加载这两层 ROS 环境。使用 `jupyter notebook` 打印的本机链接登录。

```bash
cd ~/MoveIt
source /opt/ros/humble/setup.bash
source install/local_setup.bash
export ROS_LOCALHOST_ONLY=1
python -m notebook --no-browser --ip=127.0.0.1 --port=8888 --ServerApp.port_retries=0
```

带有 `simulation()` 的单元会在本机域 167 临时启动 Panda 模拟，结束后关闭。请为本课程保留该域，一次只运行一个模拟单元。网页手册中单独打开的 RViz 使用域 42。第七章只比较正运动学，模拟执行由 ROS 2 的 mock 控制器完成。

修改课程时编辑 `docs/notebooks/*.ipynb`，清除运行输出，再在安装了 Pygments 的 Python 环境执行 `python scripts/render_notebooks.py` 重新生成静态网页。个人练习请保留在仓库外。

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
