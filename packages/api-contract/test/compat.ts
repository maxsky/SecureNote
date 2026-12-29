// 契约的兼容检查（docs/10-api.md 第 1.1 节，D44）：拿当前的契约和上一个正式版的快照（baseline/）比较。
// /api/v1 之内只做加法，新 App 连较旧的实例、旧 App 连较新的实例都要能用：
// - 不能删接口（路径加方法），成功的响应不能去掉；
// - 请求：不能删字段和参数；新加的字段、参数必须可选；原来可选的不能改成必填；类型不能变窄、枚举不能去掉值
//   （旧 App 还会这样发）；
// - 返回：不能删字段；原来必填的不能改成可选（旧 App 认为一定有）；新加的字段必须可选（新 App 连旧实例时拿不到，
//   rc.1 之后出过这样的问题）；类型不能变宽（比如多出 null，旧 App 解析不了）。返回里的枚举可以加值，
//   客户端要容忍未知的值。
// 只认契约里用到的写法：$ref、allOf、properties/required、items、additionalProperties、enum、type。

type Schema = Record<string, unknown>;

interface Operation {
    parameters?: { in: string; name: string; required?: boolean }[];
    requestBody?: { required?: boolean; content?: Record<string, { schema?: Schema }> };
    responses?: Record<string, { content?: Record<string, { schema?: Schema }> }>;
}

export interface Spec {
    paths: Record<string, Record<string, Operation>>;
    components?: { schemas?: Record<string, Schema> };
}

type Direction = 'request' | 'response';

const METHODS = new Set(['get', 'put', 'post', 'delete', 'patch', 'head', 'options']);

/** 当前的契约相对上一个正式版的不兼容之处，每条一句话。空数组表示兼容 */
export function compatibilityProblems(baseline: Spec, current: Spec): string[] {
    const problems: string[] = [];
    const seen = new Set<string>();

    const refName = (schema: Schema): string | undefined =>
        typeof schema.$ref === 'string' ? schema.$ref.replace('#/components/schemas/', '') : undefined;

    /** 展开 $ref 和 allOf：allOf 的各部分合并成一个（字段取并集，必填取并集） */
    const resolve = (spec: Spec, schema: Schema, depth = 0): Schema => {
        if (depth > 50) throw new Error('$ref nested too deeply');
        const name = refName(schema);
        if (name !== undefined) {
            const target = spec.components?.schemas?.[name];
            if (!target) throw new Error(`Unknown schema ${name}`);
            return resolve(spec, target, depth + 1);
        }
        if (!Array.isArray(schema.allOf)) return schema;
        const merged: Schema = { ...schema };
        delete merged.allOf;
        const properties: Record<string, Schema> = { ...((schema.properties as Record<string, Schema>) ?? {}) };
        const required = new Set<string>((schema.required as string[]) ?? []);
        for (const part of schema.allOf as Schema[]) {
            const resolved = resolve(spec, part, depth + 1);
            Object.assign(properties, (resolved.properties as Record<string, Schema>) ?? {});
            for (const key of (resolved.required as string[]) ?? []) required.add(key);
            for (const [key, value] of Object.entries(resolved)) {
                if (key !== 'properties' && key !== 'required' && !(key in merged)) merged[key] = value;
            }
        }
        if (Object.keys(properties).length > 0) merged.properties = properties;
        if (required.size > 0) merged.required = [...required];
        return merged;
    };

    const types = (schema: Schema): Set<string> | undefined => {
        const type = schema.type;
        if (type === undefined) return undefined;
        return new Set(Array.isArray(type) ? (type as string[]) : [type as string]);
    };

    const compare = (base: Schema, cur: Schema, direction: Direction, where: string): void => {
        // 同一对有名字的 schema 只比一次：递归的结构（比如编辑器的文档节点）不会转不出来
        const baseName = refName(base);
        const curName = refName(cur);
        if (baseName !== undefined && curName !== undefined) {
            const key = `${direction}|${baseName}|${curName}`;
            if (seen.has(key)) return;
            seen.add(key);
        }
        const b = resolve(baseline, base);
        const c = resolve(current, cur);

        const bTypes = types(b);
        const cTypes = types(c);
        if (bTypes && cTypes) {
            if (direction === 'response') {
                const added = [...cTypes].filter((t) => !bTypes.has(t));
                if (added.length > 0) problems.push(`${where}: the response type now also allows ${added.join(', ')}`);
            } else {
                const removed = [...bTypes].filter((t) => !cTypes.has(t));
                if (removed.length > 0) problems.push(`${where}: the request no longer accepts ${removed.join(', ')}`);
            }
        }

        if (direction === 'request' && Array.isArray(b.enum) && Array.isArray(c.enum)) {
            const removed = (b.enum as unknown[]).filter((value) => !(c.enum as unknown[]).includes(value));
            if (removed.length > 0) {
                problems.push(
                    `${where}: the request no longer accepts ${removed.map((v) => JSON.stringify(v)).join(', ')}`,
                );
            }
        }

        const bProps = (b.properties as Record<string, Schema>) ?? {};
        const cProps = (c.properties as Record<string, Schema>) ?? {};
        const bRequired = new Set((b.required as string[]) ?? []);
        const cRequired = new Set((c.required as string[]) ?? []);
        for (const name of Object.keys(bProps)) {
            if (!(name in cProps)) problems.push(`${where}.${name}: removed from the ${direction}`);
        }
        for (const [name, schema] of Object.entries(cProps)) {
            const path = `${where}.${name}`;
            if (!(name in bProps)) {
                if (cRequired.has(name)) problems.push(`${path}: a new ${direction} field must be optional`);
                continue;
            }
            if (direction === 'request' && cRequired.has(name) && !bRequired.has(name)) {
                problems.push(`${path}: became required in the request`);
            }
            if (direction === 'response' && bRequired.has(name) && !cRequired.has(name)) {
                problems.push(`${path}: is no longer always in the response`);
            }
            compare(bProps[name]!, schema, direction, path);
        }

        if (b.items && c.items && typeof b.items === 'object' && typeof c.items === 'object') {
            compare(b.items as Schema, c.items as Schema, direction, `${where}[]`);
        }
        if (
            b.additionalProperties &&
            c.additionalProperties &&
            typeof b.additionalProperties === 'object' &&
            typeof c.additionalProperties === 'object'
        ) {
            compare(b.additionalProperties as Schema, c.additionalProperties as Schema, direction, `${where}{}`);
        }
    };

    const jsonSchema = (content: Record<string, { schema?: Schema }> | undefined): Schema | undefined =>
        content?.['application/json']?.schema;

    for (const [path, baseOps] of Object.entries(baseline.paths)) {
        for (const [method, baseOp] of Object.entries(baseOps)) {
            if (!METHODS.has(method)) continue;
            const where = `${method.toUpperCase()} ${path}`;
            const curOp = current.paths[path]?.[method];
            if (!curOp) {
                problems.push(`${where}: the endpoint was removed`);
                continue;
            }

            const baseParams = new Map((baseOp.parameters ?? []).map((p) => [`${p.in}:${p.name}`, p]));
            const curParams = new Map((curOp.parameters ?? []).map((p) => [`${p.in}:${p.name}`, p]));
            for (const key of baseParams.keys()) {
                if (!curParams.has(key)) problems.push(`${where} parameter ${key}: removed`);
            }
            for (const [key, param] of curParams) {
                if (!param.required || param.in === 'path') continue;
                const before = baseParams.get(key);
                if (!before) problems.push(`${where} parameter ${key}: a new parameter must be optional`);
                else if (!before.required) problems.push(`${where} parameter ${key}: became required`);
            }

            const baseBody = jsonSchema(baseOp.requestBody?.content);
            const curBody = jsonSchema(curOp.requestBody?.content);
            if (baseBody && curBody) compare(baseBody, curBody, 'request', `${where} body`);
            else if (!baseBody && curBody && curOp.requestBody?.required) {
                problems.push(`${where}: now requires a request body`);
            }

            for (const [status, response] of Object.entries(baseOp.responses ?? {})) {
                const curResponse = curOp.responses?.[status];
                if (!curResponse) {
                    if (status.startsWith('2')) problems.push(`${where} ${status}: the response was removed`);
                    continue;
                }
                const baseSchema = jsonSchema(response.content);
                const curSchema = jsonSchema(curResponse.content);
                if (baseSchema && curSchema) compare(baseSchema, curSchema, 'response', `${where} ${status}`);
            }
        }
    }
    return problems;
}
