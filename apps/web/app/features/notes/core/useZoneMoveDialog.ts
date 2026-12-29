// 移动对话框自己的视图模型：主界面给的那一份（useZoneMove.ts），加上「再次验证」。
//
// 再次验证只在勾了「同时删除现有的全部备份」时才用得到，而它带着口令派生和 Passkey 的代码。
// 对话框是第一次用到时才加载的，所以这一套放在这里，不进主界面的首屏。
import { useMasterPasswordReauth } from '../../settings/core/useReauth';
import { useZoneMove } from './useZoneMove';

export function useZoneMoveDialog() {
    const move = useZoneMove();
    const reauth = useMasterPasswordReauth();
    move.attachGuard(reauth.guard);
    return {
        ...move,
        reauthDialog: reauth.dialog,
        submitReauth: reauth.submit,
        cancelReauth: reauth.cancel,
    };
}
