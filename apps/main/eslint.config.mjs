import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".local/heating/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "public/projects/ui-lab/**",
    "public/projects/demos/retail-analysis/chart.js",
  ]),
]);

export default eslintConfig;
