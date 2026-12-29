// 设置 · 验证码器 · 图标（M13 阶段 7 第 7 步，docs/15-mobile-client.md 第 6.10 节）：
// - 「下载图标包」：只在这台手机上，默认开；Wi-Fi 下打开验证码器时自动从实例下载整包，用流量时等「现在下载」（2026-12-15 定的）；
//   关掉时删掉下载的；
// - 下载的两个包的版本和个数；
// - 手动导入 Aegis 格式的图标包（zip），导入的排在下载的前面，可以删。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/app_dialog.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/size_format.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/attachments/attachments.dart' show attachmentPlatformProvider;
import '../../domain/otp/icons/icon_library.dart';
import '../../domain/otp/icons/icon_pack.dart';
import '../../domain/otp/icons/icon_pack_parser.dart';
import '../../domain/otp/icons/otp_icons.dart';
import '../../l10n/app_localizations.dart';

/// 设置页「验证码器」一节里那一行的说明：关着、还没下载、几个图标包
String otpIconsSummary(AppLocalizations l10n, bool download, OtpIconLibrary? library) {
  final count = library?.packs.length ?? 0;
  if (count > 0) return l10n.settingsOtpIconsPacks(count);
  return download ? l10n.settingsOtpIconsNone : l10n.settingsOtpIconsOff;
}

class OtpIconsPage extends ConsumerStatefulWidget {
  const OtpIconsPage({super.key});

  @override
  ConsumerState<OtpIconsPage> createState() => _OtpIconsPageState();
}

class _OtpIconsPageState extends ConsumerState<OtpIconsPage> {
  var _importing = false;

  Future<void> _import() async {
    final l10n = AppLocalizations.of(context);
    final files = await ref.read(attachmentPlatformProvider).pickFiles();
    if (files.isEmpty || !mounted) return;
    setState(() => _importing = true);
    try {
      for (final file in files) {
        try {
          final pack = await ref.read(otpIconsProvider.notifier).import(file.path);
          Toast.post(l10n.settingsOtpIconsImported(pack.name, pack.entries.length));
        } on IconPackFormatException {
          Toast.post(l10n.settingsOtpIconsImportFailed(file.name));
        }
      }
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
    } finally {
      if (mounted) setState(() => _importing = false);
    }
  }

  Future<void> _remove(OtpIconPack pack) async {
    final l10n = AppLocalizations.of(context);
    final ok = await showCupertinoDialog<bool>(
      context: context,
      builder: (dialog) => AppDialog(
        title: Text(l10n.settingsOtpIconsRemoveTitle(pack.name)),
        content: Text(l10n.settingsOtpIconsRemoveMessage),
        actions: [
          AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancel)),
          AppDialogAction(
            key: const Key('settings-otp-icons-remove-confirm'),
            isDestructiveAction: true,
            onPressed: () => Navigator.pop(dialog, true),
            child: Text(l10n.settingsOtpIconsRemove),
          ),
        ],
      ),
    );
    if (ok == true && mounted) await ref.read(otpIconsProvider.notifier).remove(pack.id);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final download = ref.watch(otpIconDownloadProvider);
    final sync = ref.watch(otpIconSyncProvider);
    final library = ref.watch(otpIconsProvider).value ?? OtpIconLibrary.empty;
    final downloaded = [
      for (final pack in library.packs)
        if (!pack.imported) pack,
    ];
    final imported = [
      for (final pack in library.packs)
        if (pack.imported) pack,
    ];

    String? status;
    var canDownload = false;
    switch (sync.phase) {
      case OtpIconSyncPhase.checking:
        status = l10n.settingsOtpIconsChecking;
      case OtpIconSyncPhase.downloading:
        status = l10n.settingsOtpIconsDownloading(formatBytes(sync.pendingBytes));
      case OtpIconSyncPhase.waitingWifi:
        status = l10n.settingsOtpIconsWaitingWifi(formatBytes(sync.pendingBytes));
        canDownload = true;
      case OtpIconSyncPhase.failed:
        status = sync.failure == OtpIconFailure.integrity
            ? l10n.settingsOtpIconsFailedIntegrity
            : l10n.settingsOtpIconsFailed;
        canDownload = true;
      case OtpIconSyncPhase.idle:
        canDownload = downloaded.isEmpty;
      case OtpIconSyncPhase.upToDate:
        break;
    }

    final downloadSection = CupertinoListSection.insetGrouped(
      header: SectionText.header(l10n.settingsOtpIconsDownloadHeader),
      footer: SectionText.footer(l10n.settingsOtpIconsDownloadFooter),
      children: [
        SwitchTile(
          switchKey: const Key('settings-otp-icons-download'),
          backgroundColor: background,
          leading: Icon(LucideIcons.download, color: primary),
          title: Text(l10n.settingsOtpIconsDownload),
          value: download,
          onChanged: (value) => unawaited(ref.read(otpIconDownloadProvider.notifier).set(value)),
        ),
        if (download) ...[
          for (final pack in downloaded)
            CupertinoListTile(
              key: Key('settings-otp-icons-pack-${pack.id}'),
              backgroundColor: background,
              leading: Icon(LucideIcons.package, color: primary),
              title: Text(pack.name),
              subtitle: Text(l10n.settingsOtpIconsPackInfo(pack.version, pack.entries.length)),
            ),
          if (status != null)
            CupertinoListTile(
              key: const Key('settings-otp-icons-status'),
              backgroundColor: background,
              leading: sync.busy
                  ? const CupertinoActivityIndicator()
                  : Icon(LucideIcons.info, color: CupertinoColors.systemGrey.resolveFrom(context)),
              title: Text(status, maxLines: 3, style: TextStyle(fontSize: 15, color: secondary)),
            ),
          if (canDownload && !sync.busy)
            CupertinoListTile(
              key: const Key('settings-otp-icons-now'),
              backgroundColor: background,
              leading: Icon(LucideIcons.refreshCw, color: primary),
              title: Text(l10n.settingsOtpIconsNow, style: TextStyle(color: primary)),
              onTap: () => unawaited(ref.read(otpIconSyncProvider.notifier).refresh(force: true, wifiOnly: false)),
            ),
        ],
      ],
    );

    final importSection = CupertinoListSection.insetGrouped(
      header: SectionText.header(l10n.settingsOtpIconsImportHeader),
      footer: SectionText.footer(l10n.settingsOtpIconsImportFooter),
      children: [
        for (final pack in imported)
          CupertinoListTile(
            key: Key('settings-otp-icons-pack-${pack.id}'),
            backgroundColor: background,
            leading: Icon(LucideIcons.folderInput, color: primary),
            title: Text(pack.name),
            subtitle: Text(l10n.settingsOtpIconsPackInfo(pack.version, pack.entries.length)),
            trailing: CupertinoButton(
              key: Key('settings-otp-icons-remove-${pack.id}'),
              padding: EdgeInsets.zero,
              onPressed: () => unawaited(_remove(pack)),
              child: Icon(LucideIcons.trash2, color: CupertinoColors.systemRed.resolveFrom(context), size: 20),
            ),
          ),
        CupertinoListTile(
          key: const Key('settings-otp-icons-import'),
          backgroundColor: background,
          leading: _importing ? const CupertinoActivityIndicator() : Icon(LucideIcons.filePlus, color: primary),
          title: Text(l10n.settingsOtpIconsImport, style: TextStyle(color: primary)),
          onTap: _importing ? null : () => unawaited(_import()),
        ),
      ],
    );

    return CupertinoPageScaffold(
      key: const Key('settings-otp-icons'),
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(middle: Text(l10n.settingsOtpIcons)),
      child: SafeArea(child: ListView(children: [downloadSection, importSection])),
    );
  }
}
