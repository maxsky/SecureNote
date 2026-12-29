// @vitest-environment jsdom
import { expect, test } from 'vitest';

import { defineFixtureTests } from './shared/fixtures';

test('这个文件在有 DOM 的环境里跑', () => {
    expect(typeof window.DOMParser).toBe('function');
});

defineFixtureTests();
