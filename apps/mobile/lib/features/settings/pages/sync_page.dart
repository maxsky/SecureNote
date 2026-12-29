// 设置 · 同步和缓存（D54）：同步（上次同步、等待上传的改动、立即同步）和附件（缓存的上限、已用多少、清空缓存、
// Wi-Fi 下预先下载图片，都是这台手机上的设置，docs/15-mobile-client.md 第 5.8 节）。App 独有：网页没有本地库和缓存。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../../core/ui/dialogs.dart';
import '../../../core/ui/grouped_list.dart';
import '../../../core/ui/size_format.dart';
import '../../../core/ui/ui_kit.dart';
import '../../../data/settings/app_settings.dart';
import '../../../domain/attachments/attachments.dart';
import '../../../domain/instances/instances_controller.dart';
import '../../../domain/library/library_providers.dart';
import '../../../domain/sync/sync_controller.dart';
import '../../../l10n/app_localizations.dart';
import 'settings_subpage.dart';

class SyncPage extends ConsumerWidget {
  const SyncPage({super.key});

  void _pickCacheLimit(BuildContext context, WidgetRef ref, int current) {
    final l10n = AppLocalizations.of(context);
    showActionSheet(
      context,
      title: l10n.settingsCacheLimit,
      actions: [
        for (final limit in AppSettings.attachmentCacheLimits)
          SheetAction(
            formatBytes(limit),
            limit == current ? LucideIcons.check : LucideIcons.hardDrive,
            () async {
              await ref.read(attachmentCacheLimitProvider.notifier).set(limit);
              ref.invalidate(attachmentCacheUsageProvider);
            },
            selected: limit == current,
            key: Key('cache-limit-$limit'),
          ),
      ],
    );
  }

  Future<void> _clearCache(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final confirmed = await showConfirm(
      context,
      title: l10n.settingsClearCache,
      message: l10n.settingsClearCacheMessage,
      confirmText: l10n.settingsClearCache,
      destructive: true,
      confirmKey: const Key('settings-clear-cache-confirm'),
    );
    if (!confirmed) return;
    await (await ref.read(attachmentFilesProvider.future))?.clear();
    ref.invalidate(attachmentCacheUsageProvider);
    Toast.post(l10n.settingsCacheCleared);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final record = ref.watch(instancesProvider.select((s) => s.current));
    final sync = ref.watch(syncControllerProvider);
    final pending = ref.watch(pendingCountProvider).value ?? 0;
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final last = sync.lastSyncedAt;
    final cacheLimit = ref.watch(attachmentCacheLimitProvider);
    final cacheUsed = ref.watch(attachmentCacheUsageProvider).value;
    final prefetch = ref.watch(prefetchImagesProvider);
    return SettingsSubpage(
      key: const Key('settings-sync-page'),
      title: l10n.settingsSyncAndCache,
      children: [
        CupertinoListSection.insetGrouped(
          header: SectionText.header(l10n.settingsSync),
          children: [
            CupertinoListTile(
              backgroundColor: background,
              title: Text(l10n.settingsLastSynced),
              additionalInfo: Text(
                last == null
                    ? l10n.settingsNeverSynced
                    : ref.watch(timeFormatProvider).full(last.millisecondsSinceEpoch),
                key: const Key('settings-last-synced'),
              ),
            ),
            CupertinoListTile(
              backgroundColor: background,
              title: Text(l10n.settingsPending),
              additionalInfo: Text('$pending', key: const Key('settings-pending')),
            ),
            CupertinoListTile(
              key: const Key('settings-sync-now'),
              backgroundColor: background,
              title: Text(l10n.settingsSyncNow, style: TextStyle(color: primary)),
              trailing: sync.syncing ? const CupertinoActivityIndicator() : null,
              onTap: record == null || record.needsLogin
                  ? null
                  : () => ref.read(syncControllerProvider.notifier).syncNow(refreshPreferences: true),
            ),
          ],
        ),
        CupertinoListSection.insetGrouped(
          header: SectionText.header(l10n.settingsAttachmentsSection),
          footer: SectionText.footer(l10n.settingsAttachmentsHint),
          children: [
            CupertinoListTile(
              key: const Key('settings-cache-limit'),
              backgroundColor: background,
              leading: Icon(LucideIcons.hardDrive, color: primary),
              title: Text(l10n.settingsCacheLimit),
              additionalInfo: Text(formatBytes(cacheLimit)),
              trailing: const CupertinoListTileChevron(),
              onTap: () => _pickCacheLimit(context, ref, cacheLimit),
            ),
            CupertinoListTile(
              key: const Key('settings-clear-cache'),
              backgroundColor: background,
              leading: Icon(LucideIcons.trash2, color: primary),
              title: Text(l10n.settingsClearCache, style: TextStyle(color: primary)),
              additionalInfo: cacheUsed == null
                  ? null
                  : Text(l10n.settingsCacheUsed(formatBytes(cacheUsed)), key: const Key('settings-cache-used')),
              onTap: () => _clearCache(context, ref),
            ),
            SwitchTile(
              switchKey: const Key('settings-prefetch-images'),
              backgroundColor: background,
              leading: Icon(LucideIcons.wifi, color: primary),
              title: Text(l10n.settingsPrefetchImages),
              value: prefetch,
              onChanged: (value) => ref.read(prefetchImagesProvider.notifier).set(value),
            ),
          ],
        ),
      ],
    );
  }
}
