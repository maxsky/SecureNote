import type { DocNode } from '../src';

/** 列出两个 JSON 的差异路径，测试失败时比一整块 JSON 的对比好读 */
export function diff(a: unknown, b: unknown, path = '$'): string[] {
    if (a === b) return [];
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
        return [`${path}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`];
    }
    if (Array.isArray(a) !== Array.isArray(b)) return [`${path}: 类型不同`];
    if (Array.isArray(a) && Array.isArray(b)) {
        const out: string[] = [];
        if (a.length !== b.length) out.push(`${path}.length: ${a.length} → ${b.length}`);
        for (let i = 0; i < Math.min(a.length, b.length); i += 1) out.push(...diff(a[i], b[i], `${path}[${i}]`));
        return out;
    }
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap((key) =>
        diff(left[key], right[key], `${path}.${key}`),
    );
}

/** 文档里出现的节点类型和标记类型（标记带 mark: 前缀） */
export function typesIn(doc: DocNode): Set<string> {
    const types = new Set<string>();
    const walk = (node: DocNode) => {
        if (node.type) types.add(node.type);
        for (const mark of node.marks ?? []) types.add(`mark:${mark.type}`);
        node.content?.forEach(walk);
    };
    walk(doc);
    return types;
}

/** 文档里所有的节点（深度优先） */
export function nodesIn(doc: DocNode): DocNode[] {
    const out: DocNode[] = [];
    const walk = (node: DocNode) => {
        out.push(node);
        node.content?.forEach(walk);
    };
    walk(doc);
    return out;
}

/** 把所有文字节点拼起来，方便断言「是否按文字显示」 */
export function textIn(doc: DocNode): string {
    return nodesIn(doc)
        .filter((node) => node.type === 'text')
        .map((node) => node.text ?? '')
        .join('⏎');
}
