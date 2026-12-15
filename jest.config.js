module.exports = {
  preset: 'react-native',
  // desktop/ is the Electron app, tested with its own vitest.
  modulePathIgnorePatterns: ['<rootDir>/desktop/'],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/desktop/'],
};
