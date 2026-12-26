import react from "@vitejs/plugin-react";
import { createVitestConfig } from "@bitmagnet/config/vitest";

export default createVitestConfig({
  plugins: [react()],
  test: { environment: "jsdom" },
});
