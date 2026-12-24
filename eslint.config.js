import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig(
  { ignores: ['dist/'] },
  js.configs.recommended,
  tseslint.configs.strict,
  { files: ['src/ui/**/*.{ts,tsx}'], extends: [reactHooks.configs.flat.recommended] },
  {
    // The simulator must be deterministic and must not depend on anything outside src/core/.
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded PRNG.' },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: 'src/core/ must be deterministic.' },
      ],
      'no-restricted-imports': [
        'error',
        { patterns: [{ regex: '^[^.]', message: 'src/core/ has no external dependencies.' },
                     { regex: '/(ui|worker|bench)/', message: 'src/core/ must not import outer layers.' }] },
      ],
    },
  },
)
