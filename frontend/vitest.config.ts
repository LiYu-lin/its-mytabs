import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        include: ["src/coach/audio/**/*.test.ts"],
        environment: "node",
    },
    resolve: {
        alias: {
            "@music-core": fileURLToPath(new URL("../music-core/src", import.meta.url)),
        },
    },
});
