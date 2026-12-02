# MoveIt 2 Jazzy 学习手册

以 Ubuntu 24.04 和 ROS 2 Jazzy 为基础，从 Panda 模拟运动规划开始学习 MoveIt 2。

[在线课程](https://qianyuan1437.github.io/moveit-jazzy-guide/)包含七章。每章有操作、预期结果和验收，涵盖环境检查、RViz、碰撞检测、C++ 接口、Setup Assistant、源码构建和综合实验。

- `docs/examples/scene_probe.py` 演示通过 MoveIt 服务施加和移除一个碰撞盒，并检查同一关节状态。
- `docs/examples/jazzy_panda_lab/` 可复制到 colcon 工作区编译，含源码、launch 和依赖说明。
- `docs/assets/moveit/` 的截图来自课程所引用的 MoveIt 官方教程版本，目录中附 BSD 3-Clause 许可。

## 本地预览

```bash
python3 -m http.server 8765 --bind 127.0.0.1 --directory docs
```

打开 <http://127.0.0.1:8765/>。课程进度保存在当前浏览器中。

## GitHub Pages

将仓库推送到 GitHub。在仓库的 **Settings → Pages** 中选择 **Deploy from a branch**，分支为 `main`，目录为 `/docs`。保存后通过 **Visit site** 查看部署地址。
