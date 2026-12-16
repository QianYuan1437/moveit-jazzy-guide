"""Humble Panda exercises. Each block owns a temporary, localhost-only mock demo."""
import fcntl
import os
import signal
import subprocess
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

import rclpy
from controller_manager_msgs.srv import ListControllers
from moveit_msgs.msg import RobotState
from moveit_msgs.srv import GetMotionPlan
from rclpy.context import Context
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import JointState

ROOT = Path(__file__).resolve().parent
JOINTS = [f"panda_joint{i}" for i in range(1, 8)]


class Panda:
    def __init__(self, node, env):
        self.node = node
        self.env = env
        self.sample = None
        node.create_subscription(JointState, "/joint_states", self.receive, qos_profile_sensor_data)

    def receive(self, msg):
        if all(joint in msg.name for joint in JOINTS):
            self.sample = msg

    def state(self):
        self.sample = None
        deadline = time.monotonic() + 8
        while self.sample is None:
            if time.monotonic() >= deadline:
                raise TimeoutError("未收到完整的 Panda 关节状态")
            rclpy.spin_once(self.node, timeout_sec=0.2, executor=self.executor)
        return RobotState(joint_state=self.sample, is_diff=True)

    def call(self, service, name, request):
        client = self.node.create_client(service, name)
        try:
            if not client.wait_for_service(timeout_sec=12):
                raise TimeoutError(f"服务未就绪 {name}")
            future = client.call_async(request)
            self.executor.spin_until_future_complete(future, timeout_sec=12)
            if not future.done():
                raise TimeoutError(f"服务超时 {name}")
            return future.result()
        finally:
            self.node.destroy_client(client)

    def controllers(self):
        response = self.call(ListControllers, "/controller_manager/list_controllers",
                             ListControllers.Request())
        return {c.name: c.state for c in response.controller}

    def run_cpp(self, delta, execute=False):
        args = ["ros2", "launch", "jazzy_panda_lab", "plan.launch.py",
                f"delta:={float(delta)}", f"execute:={str(execute).lower()}"]
        result = subprocess.run(args, env=self.env, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, text=True, timeout=30)
        lines = [line.split("]: ")[-1] for line in result.stdout.splitlines()
                 if any(key in line for key in ("panda_joint1 ", "Execution succeeded",
                                                "Target exceeds"))]
        if not lines or (execute and "Execution succeeded" not in lines):
            raise RuntimeError(result.stdout[-2400:])
        return lines


def positions(state):
    sample = state.joint_state
    by_name = dict(zip(sample.name, sample.position))
    return [by_name[j] for j in JOINTS]


@contextmanager
def simulation():
    """Serialise demos and avoid the guide's interactive RViz domain (42)."""
    if os.environ.get("ROS_DISTRO") != "humble" or os.environ.get("ROS_LOCALHOST_ONLY") != "1":
        raise RuntimeError("请使用 MoveIt · mujoco 内核并启用 ROS_LOCALHOST_ONLY=1")
    domain = 167
    env = dict(os.environ, ROS_DOMAIN_ID=str(domain))
    context = Context()
    with (ROOT / ".panda.lock").open("a") as lock, tempfile.TemporaryFile() as log:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("另一个章节正在使用模拟器，请等该单元结束。") from None
        rclpy.init(context=context, args=[], domain_id=domain)
        node = rclpy.create_node("panda_student", context=context)
        executor = rclpy.executors.SingleThreadedExecutor(context=context)
        executor.add_node(node)
        robot = Panda(node, env)
        robot.executor = executor
        proc = None
        try:
            probe = node.create_client(GetMotionPlan, "/plan_kinematic_path")
            if probe.wait_for_service(timeout_sec=0.7) or "/controller_manager" in [
                f"/{name}" for name in node.get_node_names()
            ]:
                raise RuntimeError("ROS 域 167 已有规划或控制节点，请先停止该演示。")
            proc = subprocess.Popen(
                ["ros2", "launch", str(ROOT / "panda.launch.py"),
                 "ros2_control_hardware_type:=mock_components"],
                stdout=log, stderr=subprocess.STDOUT, env=env, start_new_session=True)
            if not probe.wait_for_service(timeout_sec=20):
                log.seek(0)
                raise RuntimeError(log.read().decode(errors="replace")[-2400:])
            deadline = time.monotonic() + 18
            while True:
                status = robot.controllers()
                if all(status.get(c) == "active" for c in
                       ("panda_arm_controller", "joint_state_broadcaster", "panda_hand_controller")):
                    break
                if time.monotonic() >= deadline:
                    raise TimeoutError(f"控制器未就绪 {status}")
                time.sleep(0.25)
            robot.state()
            yield robot
        finally:
            if proc is not None and proc.poll() is None:
                proc.send_signal(signal.SIGINT)
                try:
                    proc.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    os.killpg(proc.pid, signal.SIGKILL)
                    proc.wait()
            executor.shutdown()
            node.destroy_node()
            context.try_shutdown()
