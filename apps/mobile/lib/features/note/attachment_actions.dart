// 附件相关的界面动作（M10 阶段 7）：上传被拒绝时的说法、点了笔记里的文件卡片之后打开它。
// 缓存里的普通附件是加密的（M12 阶段 5）：解密到 open/files/ 下交出去，手机锁上时删掉。
// 私密笔记本里的文件卡片（M11 阶段 6）：先说明会以明文交给别的 App，再解密到 open/vault/ 下交出去，上锁时删掉。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:drift/drift.dart' show BooleanExpressionOperators;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc show DecryptError;
import 'package:sn_store/sn_store.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/size_format.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/attachments/attachments.dart';
import '../../domain/attachments/vault_attachments.dart';
import '../../domain/instances/instance_api.dart';
import '../../domain/library/space.dart';
import '../../domain/sync/sync_controller.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';
import '../../core/ui/app_dialog.dart';

/// 选好的文件在本机就被拦下时的提示（和 Web 的说法一样）
String uploadRefusedMessage(AppLocalizations l10n, UploadRefused refusal) => switch (refusal.reason) {
  'too_large' => l10n.uploadRefusedTooLarge(refusal.name, formatBytes(refusal.maxBytes ?? 0)),
  'video_disabled' => l10n.uploadRefusedVideo(refusal.name),
  'empty' => l10n.uploadRefusedEmpty(refusal.name),
  _ => l10n.uploadRefusedDisabled,
};

/// 服务端不收这个文件的原因（首页的通知里）
String uploadFailureReason(AppLocalizations l10n, String? code) => switch (code) {
  'too_large' => l10n.uploadReasonTooLarge,
  'storage_full' => l10n.uploadReasonStorageFull,
  'attachment_type_disabled' => l10n.uploadReasonVideo,
  'attachments_disabled' => l10n.uploadReasonDisabled,
  'gone' => l10n.uploadReasonGone,
  'missing' => l10n.uploadReasonMissing,
  _ => l10n.uploadReasonOther,
};

/// 文件名里不能放进路径的字符换掉
String _safeName(String name) {
  final cleaned = name.replaceAll(RegExp(r'[/\\:*?"<>|\x00-\x1f]'), '_').trim();
  return cleaned.isEmpty || cleaned == '.' || cleaned == '..' ? 'attachment' : cleaned;
}

/// 点了笔记里的文件卡片（编辑器的 openAttachment）：本机没有就先下载（显示进度），再交给系统里能打开它的 App。
/// 交出去的是解密到缓存目录 open/files/ 下的一份，用原来的文件名，别的 App 认得出类型；手机锁上时删掉
/// （[attachmentHandOffsProvider]），App 启动时也删。私密笔记本里的见 [_openVault]
Future<void> openAttachmentFlow(BuildContext context, WidgetRef ref, String id, {Space space = Space.normal}) async {
  if (space == Space.vault) return _openVault(context, ref, id);
  final l10n = AppLocalizations.of(context);
  final db = await ref.read(currentStoreProvider.future);
  final files = await ref.read(attachmentFilesProvider.future);
  if (db == null || files == null || !attachmentIdPattern.hasMatch(id)) return;
  final row = await (db.select(db.attachments)..where((t) => t.id.equals(id))).getSingleOrNull();
  final pending = await (db.select(
    db.uploads,
  )..where((t) => t.id.equals(id) & t.scope.equals(Space.normal.scope))).getSingleOrNull();
  // 缓存里私密附件的文件（密文）不给普通笔记
  if (row == null && pending == null && await isVaultAttachmentId(db, id)) {
    Toast.post(l10n.attachmentUnavailable);
    return;
  }
  final name = row?.name ?? pending?.name ?? id;
  final mime = row?.mime ?? pending?.mime ?? 'application/octet-stream';
  var file = await files.cached(id);
  if (file == null) {
    if (row == null || row.status != 'committed' || !context.mounted) {
      Toast.post(l10n.attachmentUnavailable);
      return;
    }
    file = await _download(context, ref, files, row.id, name);
    if (file == null) return;
  }
  final target = await ref.read(attachmentHandOffsProvider).prepare(_safeName(name));
  try {
    await file.copyTo(target);
  } catch (_) {
    await deleteQuietly(target.parent);
    Toast.post(l10n.attachmentUnavailable);
    return;
  }
  final opened = await ref.read(attachmentPlatformProvider).open(target.path, mime);
  if (!opened) {
    // 没交出去：明文不留着
    await deleteQuietly(target.parent);
    Toast.post(l10n.attachmentNoApp);
  }
}

/// 私密笔记里的文件卡片：先说明会以明文交给别的 App；本机没有密文就先下载（显示进度），解密到 open/vault/ 下交出去。
/// 这份明文副本在上锁时删掉（[HandOffs]），App 启动时也删
Future<void> _openVault(BuildContext context, WidgetRef ref, String id) async {
  final l10n = AppLocalizations.of(context);
  final handle = ref.read(vaultSessionProvider).handle;
  final db = await ref.read(currentStoreProvider.future);
  final files = await ref.read(attachmentFilesProvider.future);
  if (handle == null || db == null || files == null || !attachmentIdPattern.hasMatch(id)) return;
  final row = await (db.select(db.vaultAttachments)..where((t) => t.id.equals(id))).getSingleOrNull();
  final pending = await (db.select(
    db.uploads,
  )..where((t) => t.id.equals(id) & t.scope.equals(Space.vault.scope))).getSingleOrNull();
  final wrappedDek = row?.wrappedDek ?? pending?.wrappedDek;
  final metaEnc = row?.metaEnc ?? pending?.metaEnc;
  final noncePrefix = row?.noncePrefix ?? pending?.noncePrefix;
  VaultAttachmentKey? key;
  if (wrappedDek != null && metaEnc != null && noncePrefix != null) {
    try {
      key = openVaultAttachment(handle, id: id, wrappedDek: wrappedDek, metaEnc: metaEnc, noncePrefix: noncePrefix);
    } on sc.DecryptError {
      key = null;
    } on StateError {
      return;
    }
  }
  if (key == null) {
    Toast.post(l10n.attachmentUnavailable);
    return;
  }
  final name = key.meta.name.isEmpty ? id : key.meta.name;
  if (!context.mounted) return;
  final go = await showConfirm(
    context,
    title: l10n.vaultOpenTitle,
    message: l10n.vaultOpenMessage(name),
    confirmText: l10n.vaultOpenConfirm,
    confirmKey: const Key('vault-open-confirm'),
  );
  if (!go || !context.mounted || handle.disposed) return;
  var file = await files.cached(id);
  if (file == null) {
    if (row == null || row.status != 'committed' || !context.mounted) {
      Toast.post(l10n.attachmentUnavailable);
      return;
    }
    file = await _download(
      context,
      ref,
      files,
      id,
      name,
      vault: true,
      // 服务端的解锁态没了：交给解锁状态处理（续上或者上锁）
      onVaultLocked: () => ref.read(vaultSessionProvider.notifier).serverLocked(handle),
    );
    if (file == null || handle.disposed) return;
  }
  final crypto = await ref.read(snCryptoProvider.future);
  final target = await ref.read(vaultHandOffsProvider).prepare(_safeName(name));
  try {
    await crypto.decryptFile(key.dek, key.noncePrefix, key.aad, file.file.path, target.path);
  } catch (_) {
    await deleteQuietly(target.parent);
    Toast.post(l10n.attachmentUnavailable);
    return;
  }
  final opened = await ref.read(attachmentPlatformProvider).open(target.path, key.meta.mime);
  if (!opened) {
    // 没交出去：明文不留着
    await deleteQuietly(target.parent);
    Toast.post(l10n.attachmentNoApp);
  }
}

/// 下载，期间显示进度。点「取消」只是不等了：下载照样做完、放进缓存。失败或取消时返回 null。
/// [vault]：私密附件（密文原样放进缓存）。服务端说私密笔记本上了锁（423）时调用 [onVaultLocked]
Future<CachedFile?> _download(
  BuildContext context,
  WidgetRef ref,
  AttachmentFiles files,
  String id,
  String name, {
  bool vault = false,
  void Function()? onVaultLocked,
}) async {
  final l10n = AppLocalizations.of(context);
  final client = await ref.read(instanceClientProvider)();
  if (client == null) {
    Toast.post(l10n.attachmentDownloadFailed);
    return null;
  }
  if (!context.mounted) {
    client.close();
    return null;
  }
  final progress = ValueNotifier<double?>(null);
  final navigator = Navigator.of(context, rootNavigator: true);
  var showing = true;
  var cancelled = false;
  unawaited(
    showCupertinoDialog<void>(
      context: context,
      builder: (context) => AppDialog(
        key: const Key('attachment-download'),
        title: Text(l10n.attachmentDownloading(name)),
        content: Padding(
          padding: const EdgeInsets.only(top: 12),
          child: ValueListenableBuilder<double?>(
            valueListenable: progress,
            builder: (context, value, _) => value == null
                ? const CupertinoActivityIndicator()
                : Text('${(value * 100).round()}%', key: const Key('attachment-download-progress')),
          ),
        ),
        actions: [
          AppDialogAction(
            key: const Key('attachment-download-cancel'),
            onPressed: () {
              cancelled = true;
              Navigator.of(context).pop();
            },
            child: Text(l10n.cancel),
          ),
        ],
      ),
    ).whenComplete(() => showing = false),
  );
  try {
    final file = await files.fetch(
      client,
      id,
      vault: vault,
      onProgress: (received, total) => progress.value = total == null || total == 0 ? null : received / total,
    );
    return cancelled ? null : file;
  } on ApiException catch (error) {
    if (error.status == 423 && error.code == 'vault_locked') onVaultLocked?.call();
    if (!cancelled) Toast.post(l10n.attachmentDownloadFailed);
    return null;
  } finally {
    client.close();
    // 进度不 dispose：对话框退场的动画里还在听它
    if (showing && !cancelled) navigator.pop();
  }
}
