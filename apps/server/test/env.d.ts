// 测试环境里多出来的绑定。
declare namespace Cloudflare {
    interface Env {
        DB: D1Database;
        /** test/migrations-upgrade.test.ts 用的第二个库 */
        UPGRADE_DB: D1Database;
        FILES: R2Bucket;
        /** 附件存储走哪一条路：binding 或 s3 */
        TEST_STORAGE: string;
        TEST_MIGRATIONS: import('cloudflare:test').D1Migration[];
    }
}
