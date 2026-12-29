// 不启动服务，直接从路由定义导出 OpenAPI 3.1 文档。
// 导出的文件提交到仓库，是 Web 和 App 共用的唯一契约（docs/10-api.md 第 4 节）。
//
// 用法：tsx scripts/export-openapi.ts [输出路径]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildApp, OPENAPI_INFO } from '../src/app';

const defaultOut = resolve(import.meta.dirname, '../../../packages/api-contract/openapi.json');
const out = process.argv[2] ? resolve(process.argv[2]) : defaultOut;

const document = buildApp().getOpenAPI31Document(OPENAPI_INFO);

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(document, null, 4)}\n`);

const paths = Object.keys(document.paths ?? {}).length;
const schemas = Object.keys(document.components?.schemas ?? {}).length;
console.log(`Exported ${out}: ${paths} paths, ${schemas} schemas`);
