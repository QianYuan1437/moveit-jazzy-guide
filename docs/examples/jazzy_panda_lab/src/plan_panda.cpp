#include <cmath>
#include <exception>
#include <stdexcept>
#include <thread>
#include <vector>

#if __has_include(<moveit/move_group_interface/move_group_interface.hpp>)
#include <moveit/move_group_interface/move_group_interface.hpp>
#else
#include <moveit/move_group_interface/move_group_interface.h>
#endif
#include <rclcpp/rclcpp.hpp>

namespace
{
void run_example(const rclcpp::Node::SharedPtr& node)
{
  const bool execute = node->get_parameter("execute").as_bool();
  const double delta = node->get_parameter("delta").as_double();
  if (!std::isfinite(delta))
    throw std::runtime_error("delta must be finite");

  moveit::planning_interface::MoveGroupInterface arm(node, "panda_arm");
  arm.setPlanningPipelineId("ompl");
  arm.setPlanningTime(5.0);
  arm.setMaxVelocityScalingFactor(0.2);
  arm.setMaxAccelerationScalingFactor(0.2);

  auto state = arm.getCurrentState(5.0);
  if (!state)
    throw std::runtime_error("No current joint state. Check /joint_states and its timestamps.");

  const auto* group = state->getJointModelGroup("panda_arm");
  std::vector<double> goal;
  state->copyJointGroupPositions(group, goal);
  const double start = goal.at(0);
  goal[0] += delta;
  arm.setStartState(*state);
  if (!arm.setJointValueTarget(goal))
    throw std::runtime_error("Target exceeds the configured joint limits.");

  moveit::planning_interface::MoveGroupInterface::Plan plan;
  const auto result = arm.plan(plan);
  if (result != moveit::core::MoveItErrorCode::SUCCESS)
    throw std::runtime_error("Planning failed, code " + std::to_string(result.val));

#if __has_include(<moveit/move_group_interface/move_group_interface.hpp>)
  const auto& points = plan.trajectory.joint_trajectory.points;
#else
  const auto& points = plan.trajectory_.joint_trajectory.points;  // Humble
#endif
  if (points.empty())
    throw std::runtime_error("Planner returned an empty trajectory.");

  RCLCPP_INFO(node->get_logger(), "panda_joint1 %.3f -> %.3f rad, %zu waypoints",
              start, goal[0], points.size());
  if (execute)
  {
    const auto execution = arm.execute(plan);
    if (execution != moveit::core::MoveItErrorCode::SUCCESS)
      throw std::runtime_error("Execution failed, code " + std::to_string(execution.val));
    RCLCPP_INFO(node->get_logger(), "Execution succeeded");
  }
}
}  // namespace

int main(int argc, char* argv[])
{
  rclcpp::init(argc, argv);
  auto node = rclcpp::Node::make_shared(
      "plan_panda", rclcpp::NodeOptions().automatically_declare_parameters_from_overrides(true));
  rclcpp::executors::SingleThreadedExecutor executor;
  executor.add_node(node);
  std::thread callbacks([&executor] { executor.spin(); });

  int exit_code = 0;
  try
  {
    run_example(node);
  }
  catch (const std::exception& error)
  {
    RCLCPP_ERROR(node->get_logger(), "%s", error.what());
    exit_code = 1;
  }

  executor.cancel();
  callbacks.join();
  rclcpp::shutdown();
  return exit_code;
}
