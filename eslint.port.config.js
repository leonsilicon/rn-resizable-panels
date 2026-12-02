import flatcap from "eslint-plugin-flatcap";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["**/.stage-*/**", "**/@*/**"] },
  {
    ...flatcap.configs.recommended,
    files: ["eslint.port.config.js", "packages/**/*.{js,mjs,ts,tsx}"],
    languageOptions: { parser: tseslint.parser }
  }
];
