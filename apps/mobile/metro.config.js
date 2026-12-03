const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");
const path = require("node:path");

// pnpm stores symlink targets outside the app. Metro must see that directory
// during offline APK bundling as well as local development.
const workspaceModules = path.resolve(__dirname, "../../node_modules");
module.exports = mergeConfig(getDefaultConfig(__dirname), {
  watchFolders: [workspaceModules],
  resolver: {
    nodeModulesPaths: [path.resolve(__dirname, "node_modules"), workspaceModules],
  },
  maxWorkers: 2,
});
