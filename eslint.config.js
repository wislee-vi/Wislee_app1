import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', '.workspaces/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
