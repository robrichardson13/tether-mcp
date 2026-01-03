import eslint from '@eslint/js'
import tseslint from 'typescript-eslint'
import eslintConfigPrettier from 'eslint-config-prettier'
import globals from 'globals'

export default tseslint.config(
    eslint.configs.recommended,
    ...tseslint.configs.recommended,
    eslintConfigPrettier,
    {
        languageOptions: {
            globals: {
                ...globals.node,
                Bun: 'readonly',
            },
            parserOptions: {
                ecmaVersion: 2022,
                sourceType: 'module',
            },
        },
        rules: {
            // Allow unused vars with underscore prefix (common convention)
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    argsIgnorePattern: '^_',
                    varsIgnorePattern: '^_',
                },
            ],
            // Default max file length for source files
            'max-lines': [
                'warn',
                {
                    max: 300,
                    skipBlankLines: true,
                    skipComments: true,
                },
            ],
        },
    },
    {
        // Index/barrel files should be short
        files: ['**/index.ts', '**/index.js'],
        rules: {
            'max-lines': [
                'warn',
                {
                    max: 100,
                    skipBlankLines: true,
                    skipComments: true,
                },
            ],
        },
    },
    {
        // Config files can be shorter
        files: ['*.config.ts', '*.config.js', '**/config/*.ts', '**/config/*.js'],
        rules: {
            'max-lines': [
                'warn',
                {
                    max: 150,
                    skipBlankLines: true,
                    skipComments: true,
                },
            ],
        },
    },
    {
        // Test files: allow explicit any (common for mocking) and longer files
        files: ['**/__tests__/**/*.ts', '**/*.test.ts', '**/*.spec.ts'],
        rules: {
            '@typescript-eslint/no-explicit-any': 'off',
            'max-lines': [
                'warn',
                {
                    max: 500,
                    skipBlankLines: true,
                    skipComments: true,
                },
            ],
        },
    },
    {
        // Ignore build artifacts and vault data directories (used for local dev/testing)
        ignores: ['**/node_modules/**', '**/dist/**', '**/*.d.ts', '**/data/**'],
    },
)
