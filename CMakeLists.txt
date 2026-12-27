cmake_minimum_required(VERSION 3.21)

option(TREE_SITTER_BUILD_C_TEST "Build the C binding test" OFF)
if(TREE_SITTER_BUILD_C_TEST)
  if(NOT DEFINED ENV{VCPKG_ROOT})
    message(FATAL_ERROR "Set VCPKG_ROOT to build the C binding test.")
  endif()
  set(CMAKE_TOOLCHAIN_FILE "$ENV{VCPKG_ROOT}/scripts/buildsystems/vcpkg.cmake")
  set(VCPKG_INSTALLED_DIR "${CMAKE_CURRENT_SOURCE_DIR}/vcpkg_installed" CACHE PATH "Local vcpkg packages")
  set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type")
  set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
  set(BUILD_SHARED_LIBS OFF)
endif()

file(READ tree-sitter.json manifest)
string(JSON VERSION GET "${manifest}" metadata version)
string(JSON DESCRIPTION GET "${manifest}" metadata description)
string(JSON HOMEPAGE_URL GET "${manifest}" metadata links repository)
project(tree-sitter-sed
  VERSION "${VERSION}"
  DESCRIPTION "${DESCRIPTION}"
  HOMEPAGE_URL "${HOMEPAGE_URL}"
  LANGUAGES C
)

include(GNUInstallDirs)
option(BUILD_SHARED_LIBS "Build shared libraries" ON)
option(TREE_SITTER_REUSE_ALLOCATOR "Reuse the Tree-sitter allocator" OFF)

set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS tree-sitter.json src/parser.c)
file(STRINGS src/parser.c abi REGEX "^#define LANGUAGE_VERSION [0-9]+$")
string(REGEX MATCH "[0-9]+" abi "${abi}")

add_library(tree-sitter-sed
  src/parser.c src/scanner.c
  sed_ere/src/parser.c sed_ere/src/scanner.c
)
target_include_directories(tree-sitter-sed
  PRIVATE src
  INTERFACE
    "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/bindings/c>"
    "$<INSTALL_INTERFACE:${CMAKE_INSTALL_INCLUDEDIR}>"
)
target_compile_definitions(tree-sitter-sed PRIVATE
  $<$<BOOL:${TREE_SITTER_REUSE_ALLOCATOR}>:TREE_SITTER_REUSE_ALLOCATOR>
  $<$<CONFIG:Debug>:TREE_SITTER_DEBUG>
)
set_target_properties(tree-sitter-sed PROPERTIES
  C_STANDARD 17
  C_STANDARD_REQUIRED ON
  C_EXTENSIONS OFF
  C_VISIBILITY_PRESET hidden
  POSITION_INDEPENDENT_CODE ON
  SOVERSION "${abi}.${PROJECT_VERSION_MAJOR}"
)

file(RELATIVE_PATH to_prefix "${CMAKE_INSTALL_FULL_LIBDIR}/pkgconfig" "${CMAKE_INSTALL_PREFIX}")
set(PREFIX "\${pcfiledir}/${to_prefix}")
foreach(dir LIBDIR INCLUDEDIR)
  file(RELATIVE_PATH relative "${CMAKE_INSTALL_PREFIX}" "${CMAKE_INSTALL_FULL_${dir}}")
  set(${dir} "\${prefix}/${relative}")
endforeach()
configure_file(bindings/c/tree-sitter-sed.pc.in tree-sitter-sed.pc @ONLY)

install(TARGETS tree-sitter-sed)
install(FILES bindings/c/tree_sitter/tree-sitter-sed.h DESTINATION "${CMAKE_INSTALL_INCLUDEDIR}/tree_sitter")
install(FILES "${CMAKE_CURRENT_BINARY_DIR}/tree-sitter-sed.pc" DESTINATION "${CMAKE_INSTALL_LIBDIR}/pkgconfig")
set(sed_query "${CMAKE_CURRENT_SOURCE_DIR}/queries/highlights.scm")
set(sed_ere_query "${CMAKE_CURRENT_SOURCE_DIR}/sed_ere/queries/highlights.scm")
set(highlights "${sed_query}" "${sed_ere_query}")
install(FILES "${sed_query}" DESTINATION "${CMAKE_INSTALL_DATADIR}/tree-sitter/queries/sed")
install(FILES "${sed_ere_query}" DESTINATION "${CMAKE_INSTALL_DATADIR}/tree-sitter/queries/sed_ere")

add_custom_target(ts-test COMMAND tree-sitter test WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}")

if(TREE_SITTER_BUILD_C_TEST)
  set(runtime "${VCPKG_INSTALLED_DIR}/${VCPKG_TARGET_TRIPLET}")
  find_package(unofficial-tree-sitter CONFIG REQUIRED PATHS "${runtime}" NO_DEFAULT_PATH)
  add_executable(sed-binding-test test/c/bindings.test.c)
  target_compile_options(sed-binding-test PRIVATE -UNDEBUG)
  target_link_libraries(sed-binding-test PRIVATE
    tree-sitter-sed
    unofficial::tree-sitter::tree-sitter
  )
  set_target_properties(sed-binding-test PROPERTIES
    C_STANDARD 17
    C_STANDARD_REQUIRED ON
    C_EXTENSIONS OFF
  )
  enable_testing()
  add_test(NAME sed-binding COMMAND sed-binding-test ${highlights})
  file(WRITE "${CMAKE_CURRENT_BINARY_DIR}/runtime-prefix.txt" "${runtime}\n")
endif()
