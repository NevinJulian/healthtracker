module.exports = {
  preset: 'jest-expo',
  // Override testEnvironment to node to avoid jest-expo's custom env adding
  // more winter-runtime surface area.
  // Ignore agent worktrees under .claude/ so leftover repo copies are never
  // discovered or collide with the live test suite.
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/.claude/'],
  modulePathIgnorePatterns: ['<rootDir>/.claude/'],
  testEnvironment: 'node',
  // The first screen render in a cold run transforms most of react-native's
  // lazily required modules inside the test's own timeout. Since RN 0.86 that
  // can take longer than jest's 5 s default on a 2-core runner with
  // --maxWorkers=2, which fails whichever render suite happens to run first.
  testTimeout: 15000,
  moduleNameMapper: {
    // expo/src/winter installs __ExpoImportMetaRegistry via a getter that
    // lazily requires runtime.native, which uses dynamic import(). Stub the
    // whole namespace so setup.js is a no-op.
    '^expo/src/winter(/.*)?$': '<rootDir>/__mocks__/expo-winter.js',
    '^expo-sqlite(/.*)?$': '<rootDir>/__mocks__/expo-sqlite.js',
    '^expo-asset(/.*)?$': '<rootDir>/__mocks__/expo-asset.js',
    '^@expo/vector-icons(/.*)?$': '<rootDir>/__mocks__/@expo/vector-icons.js',
    // expo-notifications pulls in native channel/permission modules unavailable
    // in Jest's node testEnvironment. Stub the whole package.
    '^expo-notifications$': '<rootDir>/__mocks__/expo-notifications.js',
    // expo-sharing, expo-camera, expo-document-picker, and expo-file-system use native
    // modules unavailable in Jest's node testEnvironment.
    '^expo-sharing$': '<rootDir>/__mocks__/expo-sharing.js',
    '^expo-camera$': '<rootDir>/__mocks__/expo-camera.js',
    '^expo-document-picker$': '<rootDir>/__mocks__/expo-document-picker.js',
    '^expo-file-system/legacy$': '<rootDir>/__mocks__/expo-file-system/legacy.js',
    '^expo-file-system$': '<rootDir>/__mocks__/expo-file-system.js',
  },
};
