// One newline-delimited JSON request per scene. No action client, controller or shared scene.
#include <ament_index_cpp/get_package_share_directory.hpp>
#include <json/json.h>
#include <rclcpp/rclcpp.hpp>
#include <moveit/kinematic_constraints/utils.h>
#include <moveit/planning_pipeline/planning_pipeline.h>
#include <moveit/robot_model_loader/robot_model_loader.h>
#include <moveit/robot_state/conversions.h>
#include <moveit/trajectory_processing/iterative_time_parameterization.h>
#include <chrono>
#include <cmath>
#include <fstream>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <unistd.h>

using State = moveit::core::RobotState;
using JsonValue = Json::Value;
using Clock = std::chrono::steady_clock;
constexpr auto group = "panda_arm";

std::string resource(const std::string& pkg, const std::string& path)
{
  std::ifstream file(ament_index_cpp::get_package_share_directory(pkg) + path);
  if (!file) throw std::runtime_error("Missing Panda model");
  std::ostringstream out;
  out << file.rdbuf();
  return out.str();
}

std::vector<double> array(const JsonValue& field, unsigned size, double limit)
{
  if (!field.isArray() || field.size() != size) throw std::invalid_argument("shape");
  std::vector<double> v;
  for (const auto& x : field) {
    if (!x.isNumeric() || !std::isfinite(x.asDouble()) || std::abs(x.asDouble()) > limit)
      throw std::invalid_argument("range");
    v.push_back(x.asDouble());
  }
  return v;
}

JsonValue angles(const State& state)
{
  JsonValue a(Json::arrayValue);
  std::vector<double> q;
  state.copyJointGroupPositions(group, q);
  for (double v : q) a.append(v);
  return a;
}

bool collision(planning_scene::PlanningScene& scene, State& state, JsonValue& out)
{
  state.update();
  collision_detection::CollisionRequest request;
  request.contacts = true;
  request.max_contacts = 10;
  collision_detection::CollisionResult result;
  scene.checkCollision(request, result, state);
  if (result.collision && !out.isMember("pair") && !result.contacts.empty()) {
    const auto& hit = result.contacts.begin();
    out["pair"] = hit->first.first + " / " + hit->first.second;
    if (!hit->second.empty())
      for (int j = 0; j < 3; ++j) out["contact"].append(hit->second.front().pos[j]);
    out["hit_q"] = angles(state);
  }
  return result.collision;
}

// Sample each edge, including the end. Bound the change per joint, not just the waypoint count.
bool clearEdge(planning_scene::PlanningScene& scene, const State& a, const State& b,
               JsonValue& out, int& checks)
{
  const int n = std::max(1, int(std::ceil(a.distance(b) / .025)));
  State x(a);
  for (int i = 1; i <= n; ++i) {
    a.interpolate(b, double(i) / n, x);
    ++checks;
    if (!x.satisfiesBounds() || collision(scene, x, out)) return false;
  }
  return true;
}

void solve(const JsonValue& in, planning_pipeline::PlanningPipeline& pipeline,
           const moveit::core::RobotModelPtr& model, JsonValue& out)
{
  auto scene = std::make_shared<planning_scene::PlanningScene>(model);
  const auto* arm = model->getJointModelGroup(group);
  State start(model);
  start.setToDefaultValues();
  start.setJointGroupPositions(arm, array(in["start"], 7, 6));
  if (!start.satisfiesBounds()) throw std::invalid_argument("start limits");
  const auto p = array(in["box"], 3, 2);
  const double size = in["size"].asDouble();
  if (!(size >= .03 && size <= .20)) throw std::invalid_argument("box size");
  if (in["enabled"].asBool()) {
    moveit_msgs::msg::CollisionObject object;
    object.id = "drag_box";
    object.header.frame_id = model->getModelFrame();
    object.operation = object.ADD;
    object.pose.orientation.w = 1;
    object.primitives.resize(1);
    object.primitives[0].type = shape_msgs::msg::SolidPrimitive::BOX;
    object.primitives[0].dimensions = {size, size, size};
    object.primitive_poses.resize(1);
    auto& pose = object.primitive_poses[0];
    pose.orientation.w = 1;
    pose.position.x = p[0]; pose.position.y = p[1]; pose.position.z = p[2];
    if (!scene->processCollisionObjectMsg(object)) throw std::runtime_error("box");
  }
  if (collision(*scene, start, out)) {out["status"] = "start"; return;}
  scene->setCurrentState(start);
  State goal(start);
  goal.setJointGroupPositions(arm, array(in["seed"], 7, 6));
  const auto xyz = array(in["target"], 3, 2);
  const auto rot = array(in["xyzw"], 4, 1.001);
  Eigen::Quaterniond orientation(rot[3], rot[0], rot[1], rot[2]);
  if (std::abs(orientation.norm()-1)>.001) throw std::invalid_argument("orientation");
  Eigen::Isometry3d target = Eigen::Isometry3d::Identity();
  target.translation() = Eigen::Vector3d(xyz[0], xyz[1], xyz[2]);
  target.linear() = orientation.normalized().toRotationMatrix();
  if (!goal.setFromIK(arm, target, "panda_hand", .055) || !goal.satisfiesBounds()) {
    out["status"] = "ik"; return;
  }
  out["goal"] = angles(goal);
  if (collision(*scene, goal, out)) {out["status"] = "goal"; return;}
  int direct_checks = 0;
  out["blocked"] = !clearEdge(*scene, start, goal, out, direct_checks);
  out["direct_checks"] = direct_checks;
  planning_interface::MotionPlanRequest req;
  req.group_name = group;
  req.planner_id = "RRTConnectkConfigDefault";
  req.allowed_planning_time = .42;
  req.num_planning_attempts = 1;
  auto& ws = req.workspace_parameters;
  ws.header.frame_id = model->getModelFrame();
  ws.min_corner.x = ws.min_corner.y = ws.min_corner.z = -1.5;
  ws.max_corner.x = ws.max_corner.y = ws.max_corner.z = 1.5;
  moveit::core::robotStateToRobotStateMsg(start, req.start_state);
  req.goal_constraints.push_back(kinematic_constraints::constructGoalConstraints(goal, arm, .0001));
  planning_interface::MotionPlanResponse result;
  if (!pipeline.generatePlan(scene, req, result) || result.error_code_.val != 1 ||
      !result.trajectory_ || !result.trajectory_->getWayPointCount()) {
    out["status"] = "failed";
    out["code"] = result.error_code_.val;
    return;
  }
  auto& trajectory = *result.trajectory_;
  trajectory_processing::IterativeParabolicTimeParameterization timing;
  if (!timing.computeTimeStamps(trajectory, .25, .25)) {out["status"] = "timing"; return;}
  int checks = 0;
  JsonValue path(Json::arrayValue), times(Json::arrayValue);
  for (size_t i=0; i<trajectory.getWayPointCount(); ++i) {
    const State& previous = i ? trajectory.getWayPoint(i-1) : start;
    const State& next = trajectory.getWayPoint(i);
    if (!clearEdge(*scene, previous, next, out, checks)) {
      out["status"] = "invalid"; return;
    }
    path.append(angles(next));
    times.append(trajectory.getWayPointDurationFromStart(i));
  }
  out["checks"] = checks;
  out["q"] = path;
  out["t"] = times;
  out["status"] = "ok";
}

int main(int argc, char** argv)
{
  // Keep stdout exclusively for replies, even if a loaded plugin prints to stdout.
  FILE* replies = fdopen(dup(STDOUT_FILENO), "w");
  if (!replies || dup2(STDERR_FILENO, STDOUT_FILENO) < 0) return 2;
  rclcpp::init(argc, argv);
  rclcpp::NodeOptions options;
  options.automatically_declare_parameters_from_overrides(true);
  options.append_parameter_override("robot_description",
    resource("moveit_resources_panda_description","/urdf/panda.urdf"));
  options.append_parameter_override("robot_description_semantic",
    resource("moveit_resources_panda_moveit_config","/config/panda.srdf"));
  options.append_parameter_override("robot_description_kinematics.panda_arm.kinematics_solver",
                                    "kdl_kinematics_plugin/KDLKinematicsPlugin");
  options.append_parameter_override("ompl.panda_arm.planner_configs",
                                    std::vector<std::string>{"RRTConnectkConfigDefault"});
  options.append_parameter_override("ompl.planner_configs.RRTConnectkConfigDefault.type",
                                    "geometric::RRTConnect");
  options.append_parameter_override("ompl.panda_arm.longest_valid_segment_fraction", .001);
  auto node = std::make_shared<rclcpp::Node>("panda_preview_"+std::to_string(getpid()), options);
  robot_model_loader::RobotModelLoader loader(node);
  auto model = loader.getModel();
  if (!model || !model->hasJointModelGroup(group)) return 3;
  planning_pipeline::PlanningPipeline pipeline(model,node,"ompl","ompl_interface/OMPLPlanner",
                                                std::vector<std::string>{});
  pipeline.displayComputedMotionPlans(false);
  pipeline.checkSolutionPaths(true);
  Json::StreamWriterBuilder writer;
  writer["indentation"] = "";
  std::string line;
  while (std::getline(std::cin,line)) {
    auto begin = Clock::now();
    JsonValue input, out;
    try {
      std::istringstream stream(line);
      stream >> input;
      // An OMPL edge can miss a contact found by the finer independent check.
      // Discard that candidate entirely before sampling another one.
      for (int attempt=1; attempt<=3; ++attempt) {
        out = JsonValue(Json::objectValue);
        solve(input,pipeline,model,out);
        out["attempts"] = attempt;
        if (out["status"] != "invalid") break;
      }
    } catch (const std::exception& e) {
      std::cerr << e.what() << std::endl;
      out["status"] = "error";
    }
    out["ms"] = std::chrono::duration<double,std::milli>(Clock::now()-begin).count();
    out["engine"] = "MoveIt";
    fprintf(replies,"%s\n",Json::writeString(writer,out).c_str());
    fflush(replies);
  }
  rclcpp::shutdown();
  return 0;
}
