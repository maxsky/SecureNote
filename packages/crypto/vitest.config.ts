import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['test/**/*.test.ts'],
        // Argon2id 每组向量要算几百毫秒，机器慢时留足余量
        testTimeout: 60_000,
    },
});
