import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/node_modules/**',
      '**/next-env.d.ts',
      '**/.claude/**',
      '**/.impeccable/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['apps/api/{src,test}/**/*.ts', 'apps/web/**/*.{ts,tsx}', 'packages/shared/src/**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ['packages/shared/src/*.test.ts', 'packages/shared/src/schemas/*.test.ts'],
          // Paylaşılan paketin testleri tsconfig dışında: hepsi varsayılan projeyle okunur (varsayılan sınır 8).
          maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 40,
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Beklenmeyen (await'siz) promise, yarıda kalan transaction ve kaybolan hata demektir.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
    },
  },
  { files: ['apps/web/{app,components,lib}/**/*.{ts,tsx}'], ...reactHooks.configs.flat.recommended },
  {
    files: ['apps/web/**/*.tsx'],
    // onClick={async () => ...} React'te olağandır; hatayı api() zaten sonuç olarak döndürür.
    rules: {
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
    },
  },
);
