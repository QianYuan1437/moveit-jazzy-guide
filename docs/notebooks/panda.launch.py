"""Start the Humble Panda mock demo without opening RViz."""
import runpy
from pathlib import Path

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription


def generate_launch_description():
    share = Path(get_package_share_directory("moveit_resources_panda_moveit_config"))
    demo = runpy.run_path(str(share / "launch/demo.launch.py"))
    actions = demo["generate_launch_description"]().entities
    return LaunchDescription([a for a in actions if getattr(a, "node_package", "") != "rviz2"])
