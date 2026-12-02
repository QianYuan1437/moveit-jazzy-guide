#!/usr/bin/env python3
"""Add a box at Panda's current hand, compare state validity, and remove it."""

import sys
import time

import rclpy
from moveit_msgs.msg import CollisionObject, RobotState
from moveit_msgs.srv import ApplyPlanningScene, GetPositionFK, GetStateValidity
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import JointState
from shape_msgs.msg import SolidPrimitive


class SceneProbe(Node):
    def __init__(self):
        super().__init__("panda_scene_probe")
        self.state = None
        self.subscription = self.create_subscription(
            JointState, "/joint_states", self.receive_state, qos_profile_sensor_data
        )
        self.fk = self.create_client(GetPositionFK, "/compute_fk")
        self.validity = self.create_client(GetStateValidity, "/check_state_validity")
        self.apply = self.create_client(ApplyPlanningScene, "/apply_planning_scene")

    def receive_state(self, msg):
        if all(f"panda_joint{i}" in msg.name for i in range(1, 8)):
            self.state = RobotState(joint_state=msg, is_diff=True)

    def call(self, client, request):
        if not client.wait_for_service(timeout_sec=5.0):
            raise RuntimeError(f"Service unavailable: {client.srv_name}")
        pending = client.call_async(request)
        rclpy.spin_until_future_complete(self, pending, timeout_sec=8.0)
        if not pending.done() or pending.result() is None:
            raise RuntimeError(f"Service did not respond: {client.srv_name}")
        return pending.result()

    def update_box(self, box):
        request = ApplyPlanningScene.Request()
        request.scene.is_diff = True
        request.scene.robot_state.is_diff = True
        request.scene.world.collision_objects = [box]
        if not self.call(self.apply, request).success:
            raise RuntimeError("MoveIt rejected the planning scene update")

    def run(self, hold_seconds):
        deadline = time.monotonic() + 8
        while self.state is None and time.monotonic() < deadline:
            rclpy.spin_once(self, timeout_sec=0.25)
        if self.state is None:
            raise RuntimeError("No complete Panda arm sample on /joint_states")

        check = GetStateValidity.Request(robot_state=self.state, group_name="panda_arm")
        baseline = self.call(self.validity, check)
        print(f"Before: valid={baseline.valid}", flush=True)
        if not baseline.valid:
            raise RuntimeError("Reset the demo to a collision-free starting state")

        fk = GetPositionFK.Request(robot_state=self.state, fk_link_names=["panda_hand"])
        fk.header.frame_id = "panda_link0"
        response = self.call(self.fk, fk)
        if response.error_code.val != 1 or not response.pose_stamped:
            raise RuntimeError(f"FK failed: {response.error_code.val}")

        pose = response.pose_stamped[0]
        box = CollisionObject(header=pose.header, id="jazzy_guide_test_box")
        box.primitives = [SolidPrimitive(type=SolidPrimitive.BOX, dimensions=[0.18] * 3)]
        box.primitive_poses = [pose.pose]
        box.operation = CollisionObject.ADD
        try:
            self.update_box(box)
            blocked = self.call(self.validity, check)
            print(f"With box: valid={blocked.valid}", flush=True)
            for contact in blocked.contacts[:5]:
                print(f"  {contact.contact_body_1} <-> {contact.contact_body_2}", flush=True)
            if blocked.valid:
                raise RuntimeError("Expected the box to overlap the hand")
            time.sleep(hold_seconds)
        finally:
            box.operation = CollisionObject.REMOVE
            self.update_box(box)

        restored = self.call(self.validity, check)
        print(f"After removal: valid={restored.valid}", flush=True)
        if not restored.valid:
            raise RuntimeError("The original state is still invalid")


def main():
    hold_seconds = float(sys.argv[1]) if len(sys.argv) > 1 else 0.0
    rclpy.init(args=[])
    node = SceneProbe()
    try:
        node.run(hold_seconds)
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == "__main__":
    main()
