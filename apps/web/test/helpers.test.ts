// app/utils/helper 下的工具函数。
import { describe, expect, it } from 'vitest';
import { describeDevice } from '../app/utils/helper/device-name';
import { formatWaitDuration } from '../app/utils/helper/duration';

describe('describeDevice', () => {
    const UA = {
        chromeWindows:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
        edgeWindows:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0',
        firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0',
        safariMac:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
        safariIphone:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
        chromeIphone:
            'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.0.0 Mobile/15E148 Safari/604.1',
        chromeAndroid:
            'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
        headless:
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36',
    };

    it.each([
        [UA.chromeWindows, 'Chrome · Windows'],
        [UA.edgeWindows, 'Edge · Windows'],
        [UA.firefoxLinux, 'Firefox · Linux'],
        [UA.safariMac, 'Safari · macOS'],
        [UA.safariIphone, 'Safari · iOS'],
        [UA.chromeIphone, 'Chrome · iOS'],
        [UA.chromeAndroid, 'Chrome · Android'],
        [UA.headless, 'Chrome · Windows'],
    ])('只有用户代理字符串时：%s', (userAgent, expected) => {
        expect(describeDevice({ userAgent })).toBe(expected);
    });

    it('有 userAgentData 时优先用它的品牌和平台', () => {
        const brands = [{ brand: 'Not)A;Brand' }, { brand: 'Chromium' }, { brand: 'Microsoft Edge' }];
        expect(describeDevice({ userAgent: UA.chromeWindows, brands, platform: 'Windows' })).toBe('Edge · Windows');
        expect(
            describeDevice({ userAgent: UA.chromeWindows, brands: [{ brand: 'Chromium' }], platform: 'Linux' }),
        ).toBe('Chromium · Linux');
    });

    it('自称是 Mac 但有多点触摸的是 iPad', () => {
        expect(describeDevice({ userAgent: UA.safariMac, maxTouchPoints: 5 })).toBe('Safari · iPadOS');
        expect(describeDevice({ userAgent: UA.safariMac, maxTouchPoints: 0 })).toBe('Safari · macOS');
    });

    it('认不出来时给出占位的名字，而不是空字符串', () => {
        expect(describeDevice({ userAgent: '' })).toBe('浏览器 · 未知系统');
    });

    it('结果不超过服务端对设备名的长度限制（100 个字符）', () => {
        for (const userAgent of Object.values(UA)) {
            expect(describeDevice({ userAgent }).length).toBeLessThanOrEqual(100);
        }
    });
});

describe('formatWaitDuration', () => {
    it.each([
        [0, '1 秒'],
        [0.2, '1 秒'],
        [59, '59 秒'],
        [60, '1 分钟'],
        [65, '1 分 5 秒'],
        [3599, '59 分 59 秒'],
        [3600, '约 1 小时'],
        [3601, '约 1 小时 1 分钟'],
        [7190, '约 2 小时'],
        [86400, '约 24 小时'],
    ])('%d 秒 → %s', (seconds, expected) => {
        expect(formatWaitDuration(seconds)).toBe(expected);
    });
});
