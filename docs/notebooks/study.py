"""Small, inspectable adapters shared by the one-step Panda notebooks."""
import atexit
import os
import subprocess
import xml.etree.ElementTree as ET
from contextlib import ExitStack
from copy import deepcopy
from pathlib import Path

import numpy as np
import yaml
from ament_index_python.packages import get_package_share_directory
from moveit_msgs import msg, srv
from rclpy.action import ActionClient
from shape_msgs.msg import SolidPrimitive

from moveit_lab import JOINTS, positions, simulation

ROOT = Path(__file__).resolve().parent
_session = ExitStack()


def start():
    """Open exactly one mock simulation per kernel, including on rerun."""
    stop()
    return _session.enter_context(simulation())


def stop():
    """Close our mock controller and ROS context, even after rerunning stop()."""
    _session.close()


atexit.register(stop)


def share(package):
    return Path(get_package_share_directory(package))


def config(filename):
    return share("moveit_resources_panda_moveit_config") / "config" / filename


def read_yaml(filename):
    return yaml.safe_load(config(filename).read_text())


def urdf():
    return ET.parse(share("moveit_resources_panda_description") / "urdf/panda.urdf")


def xyz(pose):
    p = pose.pose.position
    return np.array([p.x, p.y, p.z])


def fk(robot, state, link="panda_hand"):
    request = srv.GetPositionFK.Request(robot_state=state, fk_link_names=[link])
    request.header.frame_id = "panda_link0"
    result = robot.call(srv.GetPositionFK, "/compute_fk", request)
    if result.error_code.val != 1:
        raise ValueError(f"FK error {result.error_code.val}")
    return result.pose_stamped[0]


def at(state, angles, names=JOINTS):
    """Copy a RobotState and set joint positions by name, never by message order."""
    result = deepcopy(state)
    sample = result.joint_state
    for name, value in zip(names, angles, strict=True):
        sample.position[sample.name.index(name)] = float(value)
    return result


def joint(name, value, tolerance=0.001):
    return msg.JointConstraint(joint_name=name, position=float(value),
                               tolerance_above=tolerance, tolerance_below=tolerance,
                               weight=1.0)


def request(start, delta):
    """The joint goal from lesson 06, reused for the other planning experiments."""
    req = srv.GetMotionPlan.Request()
    spec = req.motion_plan_request
    spec.start_state = deepcopy(start)
    spec.group_name = "panda_arm"
    spec.pipeline_id = "ompl"
    spec.allowed_planning_time = 4.0
    spec.num_planning_attempts = 1
    spec.max_velocity_scaling_factor = 0.2
    spec.max_acceleration_scaling_factor = 0.2
    target = positions(start)
    target[0] += delta
    joints = [joint(k, v) for k, v in zip(JOINTS, target, strict=True)]
    spec.goal_constraints = [msg.Constraints(joint_constraints=joints)]
    return req


def plan(robot, req):
    out = robot.call(srv.GetMotionPlan, "/plan_kinematic_path", req)
    result = out.motion_plan_response
    if result.error_code.val != 1:
        raise RuntimeError(f"MoveIt planning error {result.error_code.val}")
    return result.trajectory.joint_trajectory


def times(path):
    return np.array([p.time_from_start.sec + p.time_from_start.nanosec * 1e-9
                     for p in path.points])


def ptp(robot, start, target):
    """Plan one Pilz point-to-point segment and return its joint trajectory."""
    req = request(start, 0.0)
    spec = req.motion_plan_request
    spec.pipeline_id = "pilz_industrial_motion_planner"
    spec.planner_id = "PTP"
    for joint_goal, angle in zip(spec.goal_constraints[0].joint_constraints, target, strict=True):
        joint_goal.position = float(angle)
    return plan(robot, req)


def column(path, name="panda_joint1", field="positions"):
    idx = path.joint_names.index(name)
    return np.array([getattr(p, field)[idx] for p in path.points])


def states(start, path):
    return [at(start, p.positions, path.joint_names) for p in path.points]


def box(pose, side, name="lesson_box"):
    obj = msg.CollisionObject(id=name, header=deepcopy(pose.header))
    obj.primitives = [SolidPrimitive(type=SolidPrimitive.BOX, dimensions=[float(side)] * 3)]
    obj.primitive_poses = [deepcopy(pose.pose)]
    return obj


def apply(robot, world=(), attached=()):
    req = srv.ApplyPlanningScene.Request()
    req.scene.is_diff = True
    req.scene.robot_state.is_diff = True
    req.scene.world.collision_objects = list(world)
    req.scene.robot_state.attached_collision_objects = list(attached)
    return robot.call(srv.ApplyPlanningScene, "/apply_planning_scene", req).success


def scene(robot):
    req = srv.GetPlanningScene.Request()
    parts = msg.PlanningSceneComponents
    req.components.components = parts.WORLD_OBJECT_GEOMETRY | parts.ROBOT_STATE_ATTACHED_OBJECTS
    return robot.call(srv.GetPlanningScene, "/get_planning_scene", req).scene


def valid(robot, state):
    req = srv.GetStateValidity.Request(robot_state=state, group_name="panda_arm")
    return robot.call(srv.GetStateValidity, "/check_state_validity", req).valid


def action(robot, kind, name, goal):
    """Send one action to the mock graph. Wait for acceptance and final result."""
    client = ActionClient(robot.node, kind, name)

    def wait(future):
        robot.executor.spin_until_future_complete(future, timeout_sec=25)
        if not future.done():
            raise TimeoutError(name)
        return future.result()

    try:
        if not client.wait_for_server(timeout_sec=8):
            raise TimeoutError(name)
        handle = wait(client.send_goal_async(goal))
        if not handle.accepted:
            raise RuntimeError(f"{name} rejected")
        return wait(handle.get_result_async()).result
    finally:
        client.destroy()


def build_cpp():
    """Build only this workspace's example, using Ubuntu's ROS toolchain."""
    env = {k: os.environ[k] for k in ("HOME", "USER", "LANG") if k in os.environ}
    env["PATH"] = "/usr/local/bin:/usr/bin:/bin"
    command = ("source /opt/ros/humble/setup.bash && "
               "colcon build --symlink-install --packages-select jazzy_panda_lab "
               "--cmake-args -DPython3_EXECUTABLE=/usr/bin/python3")
    result = subprocess.run(["bash", "-c", command], env=env, text=True, cwd=ROOT,
                            capture_output=True, timeout=360)
    if result.returncode:
        raise RuntimeError(result.stderr[-2500:])
    return result.stdout.strip().splitlines()[-1]


def mj_model():
    """Geometry-only FK model. Placeholder inertia does not model Panda dynamics."""
    import mujoco

    root = urdf().getroot()
    ET.SubElement(ET.SubElement(root, "mujoco"), "compiler", fusestatic="false")
    for link in root.findall("link"):
        for tag in ("visual", "collision", "inertial"):
            for child in link.findall(tag):
                link.remove(child)
        inertia = ET.SubElement(link, "inertial")
        ET.SubElement(inertia, "mass", value="1")
        ET.SubElement(inertia, "inertia", ixx=".01", iyy=".01", izz=".01",
                      ixy="0", ixz="0", iyz="0")
    return mujoco.MjModel.from_xml_string(ET.tostring(root, encoding="unicode"))


def mj_hand(model, angles):
    import mujoco

    data = mujoco.MjData(model)
    for joint_name, angle in zip(JOINTS, angles, strict=True):
        data.joint(joint_name).qpos[0] = angle
    mujoco.mj_forward(model, data)
    return data.body("panda_hand").xpos.copy()


def draw(t, y, ylabel, other=None):
    import matplotlib.pyplot as plt

    _, ax = plt.subplots(figsize=(7, 3), layout="constrained")
    ax.plot(t, y, "o-", color="#1a68bb", label="A", markersize=4)
    if other is not None:
        ax.plot(t, other, "--", color="#d65a2b", label="B")
        ax.legend()
    ax.set(xlabel="Time (s)", ylabel=ylabel)
    ax.grid(alpha=.2)
    plt.show()


def preview(angle, duration):
    """Bind two sliders to a single ipympl canvas, independent of the ROS graph."""
    import ipywidgets as ui
    import matplotlib.pyplot as plt

    with plt.ioff():
        fig, axes = plt.subplots(1, 2, figsize=(8, 3.3), layout="constrained")
    lines = []
    for ax, label, color in zip(axes, ["Position (rad)", "Velocity (rad/s)"],
                                ["#1866bf", "#00836b"]):
        ax.set(xlabel="Time (s)", ylabel=label)
        ax.grid(alpha=0.22)
        lines.append(ax.plot([], [], lw=2.5, color=color)[0])
    summary = ui.Label()
    s = np.linspace(0, 1, 101)

    def update(change=None):
        q = angle.value * (10*s**3 - 15*s**4 + 6*s**5)
        dq = 30 * angle.value * s**2 * (1-s)**2 / duration.value
        for ax, line, y in zip(axes, lines, (q, dq)):
            line.set_data(s * duration.value, y)
            ax.relim()
            ax.autoscale_view()
        summary.value = f"终点 {q[-1]:.2f} rad，峰值速度 {abs(dq).max():.3f} rad/s"
        fig.canvas.draw_idle()

    angle.observe(update, names="value")
    duration.observe(update, names="value")
    update()
    return ui.VBox([angle, duration, summary, fig.canvas])


def table(frame):
    from IPython.display import HTML, display
    from itables import options, show
    from itables.javascript import generate_init_offline_itables_html

    display(HTML(generate_init_offline_itables_html(options.dt_bundle)))
    show(frame, connected=False, pageLength=5, showIndex=False)


def routes(baseline, detour, center, obstacle):
    """Show identical axes and the oriented obstacle for both tool paths."""
    from itertools import product
    import matplotlib.pyplot as plt
    from scipy.spatial.transform import Rotation

    q = center.pose.orientation
    rotation = Rotation.from_quat([q.x, q.y, q.z, q.w])
    half = np.asarray(obstacle.primitives[0].dimensions) / 2
    offsets = np.array(list(product([-1, 1], repeat=3))) * half
    corners = rotation.apply(offsets) + xyz(center)
    fig = plt.figure(figsize=(8, 5), layout="constrained")
    ax = fig.add_subplot(projection="3d")
    ax.plot(*baseline.T, "--", color="#aa4620", label="Original")
    ax.plot(*detour.T, color="#1461b2", lw=2.5, label="Replanned")
    ax.scatter(*baseline[[0, -1]].T, c=["#008364", "#ab3526"], s=48)
    for i in range(8):
        for bit in (1, 2, 4):
            if not i & bit:
                ax.plot(*corners[[i, i | bit]].T, color="#8c532b", alpha=0.8)
    span = np.ptp(np.vstack([baseline, detour, corners]), axis=0)
    ax.set_box_aspect(span)
    ax.set(xlabel="X (m)", ylabel="Y (m)", zlabel="Z (m)")
    ax.legend()
    plt.show()
