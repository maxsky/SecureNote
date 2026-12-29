// 与请求来源有关的小工具。

/** 客户端 IP。在 Cloudflare 上由 CF-Connecting-IP 提供；本地开发和测试时可能没有。 */
export function clientIp(request: Request): string {
    return request.headers.get('CF-Connecting-IP') ?? '0.0.0.0';
}

/**
 * IP 所在的网段：IPv4 取 /24，IPv6 取 /48。
 * 登录失败按网段分桶计数，日志里也只记网段，不记完整 IP。
 */
export function ipSegment(ip: string): string {
    if (ip.includes(':')) {
        const groups = expandIpv6(ip);
        return `${groups.slice(0, 3).join(':')}::/48`;
    }
    const parts = ip.split('.');
    if (parts.length !== 4) return 'unknown';
    return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
}

function expandIpv6(ip: string): string[] {
    const [head = '', tail = ''] = ip.split('::');
    const headGroups = head ? head.split(':') : [];
    const tailGroups = tail ? tail.split(':') : [];
    const missing = Math.max(0, 8 - headGroups.length - tailGroups.length);
    const groups = ip.includes('::') ? [...headGroups, ...Array<string>(missing).fill('0'), ...tailGroups] : headGroups;
    return groups.map((g) => g.replace(/^0+(?=.)/, '').toLowerCase());
}
