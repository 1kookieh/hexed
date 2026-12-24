import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

/** Dependencies point inwards: each folder only imports from the ones below it. */
const forbid = (files, folders) => ({
  files,
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: folders.map((name) => ({
          group: [`**/${name}/**`],
          message: "Breaks the dependency direction.",
        })),
      },
    ],
  },
});

export default tseslint.config(
  {
    ignores: [
      "out/",
      "release/",
      "node_modules/",
      "coverage/",
      ".*/",
      "mod/",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      eqeqeq: ["error", "always", { null: "ignore" }],
    },
  },
  {
    files: ["src/renderer/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  forbid(["src/core/**/*.ts"], ["data", "game", "main", "renderer", "cli"]),
  forbid(["src/data/**/*.ts", "src/game/**/*.ts"], ["main", "renderer", "cli"]),
  forbid(["src/renderer/**/*.{ts,tsx}"], ["data", "game", "main", "cli"]),
);
