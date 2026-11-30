const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// expo-sqlite ships a WebAssembly build for web. Android and iOS use the native
// implementation and never load it, but Metro still has to resolve the asset
// during a web bundle — which is what the prerender smoke test uses.
config.resolver.assetExts.push('wasm');

module.exports = config;
