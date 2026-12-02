cmake_minimum_required(VERSION 3.22)
project(jazzy_panda_lab)

find_package(ament_cmake REQUIRED)
find_package(rclcpp REQUIRED)
find_package(moveit_ros_planning_interface REQUIRED)

add_executable(plan_panda src/plan_panda.cpp)
target_compile_features(plan_panda PRIVATE cxx_std_17)
ament_target_dependencies(plan_panda rclcpp moveit_ros_planning_interface)
install(TARGETS plan_panda DESTINATION lib/${PROJECT_NAME})
install(DIRECTORY launch DESTINATION share/${PROJECT_NAME})
install(FILES LICENSE.txt DESTINATION share/${PROJECT_NAME})
ament_package()
