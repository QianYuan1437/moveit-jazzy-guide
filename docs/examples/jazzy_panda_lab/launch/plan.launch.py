from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node
from launch_ros.parameter_descriptions import ParameterValue
from moveit_configs_utils import MoveItConfigsBuilder


def generate_launch_description():
    config = MoveItConfigsBuilder(
        "moveit_resources_panda", package_name="moveit_resources_panda_moveit_config"
    ).to_moveit_configs()
    return LaunchDescription([
        DeclareLaunchArgument("execute", default_value="false"),
        DeclareLaunchArgument("delta", default_value="0.15"),
        Node(
            package="jazzy_panda_lab",
            executable="plan_panda",
            output="screen",
            parameters=[
                config.robot_description,
                config.robot_description_semantic,
                config.robot_description_kinematics,
                {
                    "execute": ParameterValue(LaunchConfiguration("execute"), value_type=bool),
                    "delta": ParameterValue(LaunchConfiguration("delta"), value_type=float),
                },
            ],
        ),
    ])
