// The phone app's own lint rules, Expo's. The website's config (../../eslint.config.mjs) skips apps/.
const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
    globalIgnores(['dist/*', '.expo/*', 'public/canvaskit.wasm']),
    expoConfig,
    // app.config.js runs in Node, as CommonJS.
    { files: ['*.config.js'], languageOptions: { globals: { __dirname: 'readonly' } } },
    {
        // Either package's own index brings in all it has: 2,000 icons (1.9 MB), 14 font files.
        files: ['src/**/*.{ts,tsx}'],
        ignores: ['src/ui/icons.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: [
                        { name: 'lucide-react-native', message: 'Import icons from ~/ui/icons, and add new ones there: the package itself brings all 2,000.' },
                        { name: '@expo-google-fonts/plus-jakarta-sans', message: 'Import one weight from its own folder, as ~/theme/type does: the package itself brings all 14.' },
                    ],
                },
            ],
        },
    },
    {
        // Reanimated's layout animations can leave a native view behind when something above it
        // changes height (Home, 15 Nov 2026: the coin and totals stayed 236 points low after the
        // notifications card went away). Content in the page's flow fades in with <Appear>.
        files: ['src/**/*.tsx'],
        ignores: ['src/ui/Toast.tsx', 'src/app/onboarding.tsx'],
        rules: {
            'no-restricted-syntax': [
                'error',
                {
                    selector: "JSXAttribute[name.name=/^(entering|exiting|layout)$/]",
                    message: 'Use <Appear> from ~/ui/Appear: layout animations can strand a view when the content above it changes height.',
                },
            ],
        },
    },
]);
