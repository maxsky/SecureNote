// 桥协议的网页这一端（docs/15-mobile-client.md 第 5.2、5.3 节）。
// App → 网页：App 调用 runJavaScript('window.snBridge.receive({...})')，参数是一个 JSON 对象。
// 网页 → App：App 用 addJavaScriptChannel 注入的 SnBridge.postMessage(字符串)。
// 带 id 的消息是请求，网页用 type 为 response、id 相同的消息回应；不带 id 的是通知。
export const BRIDGE_VERSION = 1;

export interface BridgeMessage {
    v: number;
    id?: number;
    type: string;
    payload?: unknown;
}

declare global {
    interface Window {
        SnBridge?: { postMessage(message: string): void };
        snBridge?: { receive(message: BridgeMessage): void };
    }
}

type Handler = (payload: any) => unknown;
const handlers = new Map<string, Handler>();

export function post(type: string, payload: unknown = {}, id?: number): void {
    const message: BridgeMessage = { v: BRIDGE_VERSION, type, payload };
    if (id !== undefined) message.id = id;
    window.SnBridge?.postMessage(JSON.stringify(message));
}

export function on(type: string, handler: Handler): void {
    handlers.set(type, handler);
}

const messageOf = (error: unknown) => String((error as Error)?.message ?? error);

async function receive(message: BridgeMessage): Promise<void> {
    const { id, type } = message;
    try {
        if (message.v !== BRIDGE_VERSION) throw new Error(`bridge version ${message.v} is not supported`);
        const handler = handlers.get(type);
        if (!handler) throw new Error(`unknown message type: ${type}`);
        const result = await handler(message.payload ?? {});
        if (id !== undefined) post('response', { ok: true, result: result ?? null }, id);
    } catch (error) {
        if (id !== undefined) post('response', { ok: false, error: messageOf(error) }, id);
        else post('error', { type, error: messageOf(error) });
    }
}

export function installBridge(): void {
    window.snBridge = { receive: (message) => void receive(message) };
}
