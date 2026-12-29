// 存不到服务器上的原因（D46，和 Web 的 notes/core/pending-notes.ts 的 UnsentReason 一样）：连不上服务器，
// 或者暂停写入（写保护、Cloudflare 的 D1 额度用完、今天的请求额度用完）。断网时新建、服务端还没收到过的笔记，
// 列表和编辑页上据此标「离线，未上传」「暂停写入，未上传」。App 不监听网络状态：「连不上」是最近一次同步的结果。
import 'package:clock/clock.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_store/sn_store.dart';

import '../editor/editor_providers.dart';
import 'sync_controller.dart';

part 'upload_hold.g.dart';

enum UploadHold { offline, paused }

/// 现在推不上去的原因；推得上去（或者还不知道）时为 null
UploadHold? uploadHoldOf(SyncView view, SyncStateRow? state, {required int now}) {
  if ((state?.pausedUntil ?? 0) > now) return UploadHold.paused;
  if ((state?.pushPausedUntil ?? 0) > now &&
      const {'write_protected', 'quota_exhausted'}.contains(state?.pushPauseReason)) {
    return UploadHold.paused;
  }
  if (view.status == SyncStatus.offline) return UploadHold.offline;
  return null;
}

@riverpod
UploadHold? uploadHold(Ref ref) => uploadHoldOf(
  ref.watch(syncControllerProvider),
  ref.watch(syncStateRowProvider).value,
  now: clock.now().millisecondsSinceEpoch,
);
