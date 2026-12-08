// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // UI copy is Italian: apostrophes everywhere.
    rules: { 'react/no-unescaped-entities': 'off' },
  },
]);
