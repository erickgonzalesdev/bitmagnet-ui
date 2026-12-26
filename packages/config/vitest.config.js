import { defineConfig } from "vitest/config";

export const baseVitestConfig = {
  test: {
    environment: "node",
    globals: true,
    restoreMocks: true,
  },
};

export function createVitestConfig(overrides = {}) {
  return defineConfig({
    ...overrides,
    test: {
      ...baseVitestConfig.test,
      ...(overrides.test ?? {}),
    },
  });
}

export default createVitestConfig;
