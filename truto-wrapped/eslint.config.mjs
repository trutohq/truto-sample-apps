import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  // engine and player: dense hand-written animation code, ported as-is; not worth reshaping before launch.
  { ignores: ['node_modules/**', 'dist/**', '.wrangler/**', 'src/engine/**', 'src/player/**', 'src/vendor/**'] },
  tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  // shortcut: the Truto client and card maths were ported from plain JS with loose types; tighten when they change.
  { rules: { '@typescript-eslint/no-explicit-any': 'off' } },
);
