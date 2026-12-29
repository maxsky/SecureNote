// @vitest-environment node
import { expect, test } from 'vitest';

import { defineFixtureTests } from './shared/fixtures';

test('这个文件在没有 DOM 的环境里跑', () => {
    expect(typeof document).toBe('undefined');
});

defineFixtureTests();
