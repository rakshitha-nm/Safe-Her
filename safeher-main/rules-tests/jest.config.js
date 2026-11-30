/**
 * Security-rules tests run against the Firestore emulator in a plain Node
 * environment, not the React Native one, so they use their own config.
 */
module.exports = {
  rootDir: __dirname,
  testEnvironment: 'node',
  testMatch: ['<rootDir>/**/*.test.js'],
  testTimeout: 20000,
};
