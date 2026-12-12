import { expect, it } from "vitest";

const sources = import.meta.glob<string>("../src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

it("the fake-data demo is loaded only from main.tsx, behind the demo-mode check, so production builds drop it", () => {
  const importers = Object.entries(sources).filter(([, text]) => /["']\.{1,2}\/(?:.*\/)?demo["']/.test(text)).map(([f]) => f);
  expect(importers).toEqual(["../src/main.tsx"]);
  expect(sources["../src/main.tsx"]).toMatch(/import\.meta\.env\.MODE === "demo"\)\s*void import\(/);
});
