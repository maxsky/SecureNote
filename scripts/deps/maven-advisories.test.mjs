// 读 App 的 Maven 依赖清单（scripts/deps/maven-advisories.mjs）。node --test scripts/
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mavenPackages } from './maven-advisories.mjs';

test('每行「组:名:版本」，说明和空行跳过；OSV 的包名是「组:名」', () => {
    const text = '# header\n\nandroidx.core:core:1.16.0\r\ncom.google.guava:guava:33.4.0-android\n';
    assert.deepEqual(mavenPackages(text), [
        { name: 'androidx.core:core', version: '1.16.0' },
        { name: 'com.google.guava:guava', version: '33.4.0-android' },
    ]);
});

test('不是坐标的行直接报错，不悄悄跳过', () => {
    assert.throws(() => mavenPackages('androidx.core:core\n'), /not a Maven coordinate/);
    assert.throws(() => mavenPackages('a:b:c d\n'), /not a Maven coordinate/);
});
