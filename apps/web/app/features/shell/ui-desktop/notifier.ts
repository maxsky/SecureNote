// useNotify() 的桌面实现：包装 Naive UI 的消息提示。
import type { MessageApi } from 'naive-ui';
import type { Notifier } from '../core/notify';

export function createNaiveNotifier(message: MessageApi): Notifier {
    return {
        success: (text) => void message.success(text),
        error: (text) => void message.error(text, { duration: 6000 }),
        info: (text) => void message.info(text),
    };
}
