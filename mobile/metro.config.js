const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// The mobile app imports shared modules from outside its project directory.
config.watchFolders.push(path.resolve(__dirname, "../shared"));

module.exports = config;
