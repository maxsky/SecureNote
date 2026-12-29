import { defineConfig } from 'drizzle-kit';

// 迁移文件由 drizzle-kit 根据 src/db/schema.ts 生成，再交给 `wrangler d1 migrations apply` 执行。
// 约定：一个版本内的迁移只做加法（docs/16-deployment.md 第 6.2 节）。
export default defineConfig({
    dialect: 'sqlite',
    schema: './src/db/schema.ts',
    out: './migrations',
});
