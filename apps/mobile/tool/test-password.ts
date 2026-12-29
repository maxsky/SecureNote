// 本地测试实例的主密码（tool/test-instance.ts 认领时用，tool/web-actor.ts 登录时用）。
// 集成测试和 sn_store 的真实实例测试里各有一份同样的常量（Dart 那边引用不了这里）。
// 在设备上用 adb 输入密码时（发布版的走查，docs/17-testing.md 第 9 节）输入不了中文，可以用环境变量 SN_TEST_PASSWORD
// 换成只有 ASCII 的；起实例和造数据的两边要设同一个
export const TEST_PASSWORD = process.env.SN_TEST_PASSWORD || 'correct horse battery staple 中文口令';
