// 设置 · 私密笔记本（M11 阶段 5，docs/15-mobile-client.md 第 6 节，照 Web 设置里的「私密笔记本」）：状态和立即上锁、
// 用指纹解锁（没有指纹硬件的不显示）、离开多久后上锁、修改二级密码、重新生成恢复密钥。删除和重建只在
// 网页版做（2026-12-03 定的，D43），这里一句说明指过去。还没创建时只有一行「创建私密笔记本」。
//
// 打开指纹解锁要用到 Vault Key，所以要解锁着；关掉不用。离开多久后上锁是这台手机上的设置。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/vault_key.dart';
import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../domain/library/library_providers.dart';
import '../../core/ui/ui_kit.dart';
import '../../data/settings/app_settings.dart';
import '../../domain/auth/reauth.dart';
import '../../domain/vault/vault_device.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';
import '../vault/reauth_dialog.dart';
import '../vault/vault_entry.dart';
import '../vault/vault_texts.dart';
import 'pages/security_page.dart' show appLockAfterLabel;

class VaultSettingsSection extends ConsumerStatefulWidget {
  const VaultSettingsSection({super.key});

  @override
  ConsumerState<VaultSettingsSection> createState() => _VaultSettingsSectionState();
}

class _VaultSettingsSectionState extends ConsumerState<VaultSettingsSection> {
  bool _loading = false;
  bool _toggling = false;
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    if (ref.read(vaultSessionProvider).phase == VaultPhase.unknown) _load();
    // 可能刚去系统设置里录了指纹
    _lifecycle = AppLifecycleListener(onShow: () => ref.invalidate(biometricAvailabilityProvider));
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (_loading) return;
    setState(() => _loading = true);
    try {
      await ref.read(vaultSessionProvider.notifier).refresh();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleFingerprint(bool on) async {
    final l10n = AppLocalizations.of(context);
    final session = ref.read(vaultSessionProvider.notifier);
    if (!on) {
      await session.disableDevice();
      Toast.post(l10n.vaultFingerprintDisabled);
      return;
    }
    if (ref.read(vaultSessionProvider).handle == null) {
      final go = await showConfirm(
        context,
        title: l10n.settingsVaultNeedUnlockTitle,
        message: l10n.settingsVaultNeedUnlockFingerprint,
        confirmText: l10n.settingsVaultGoUnlock,
        confirmKey: const Key('settings-vault-go-unlock'),
      );
      if (go && mounted) openVault(context, ref);
      return;
    }
    setState(() => _toggling = true);
    try {
      await session.enableDevice(
        BiometricPromptText(
          title: l10n.vaultFingerprintEnableTitle,
          subtitle: l10n.vaultFingerprintEnableSubtitle,
          negative: l10n.cancel,
        ),
        // 服务端要求最近再次验证过主密码时才问（刚登录、刚验证过就不问）
        reauth: () async => mounted && await showReauthDialog(context),
      );
      Toast.post(l10n.vaultFingerprintEnabled);
    } on ReauthCancelled {
      // 在主密码框里点了取消：什么都没开，也不用提示
    } on VaultDeviceException catch (error) {
      final text = describeDeviceProblem(l10n, error.problem);
      if (text != null && mounted) await showNotice(context, text);
    } catch (error) {
      if (mounted) await showNotice(context, describeVaultError(l10n, error));
    } finally {
      if (mounted) setState(() => _toggling = false);
    }
  }

  void _pickLockAfter(int current) {
    final l10n = AppLocalizations.of(context);
    showActionSheet(
      context,
      title: l10n.settingsVaultLockAfter,
      actions: [
        for (final seconds in AppSettings.appLockAfters)
          SheetAction(
            appLockAfterLabel(l10n, seconds),
            seconds == current ? LucideIcons.check : LucideIcons.timer,
            () => ref.read(vaultLockAfterProvider.notifier).set(seconds),
            selected: seconds == current,
            key: Key('vault-lock-after-$seconds'),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final phase = ref.watch(vaultSessionProvider.select((s) => s.phase));
    final unlocked = ref.watch(vaultUnlockedProvider);
    final device = ref.watch(vaultSessionProvider.select((s) => s.deviceUnlock)) == true;
    final params = ref.watch(vaultSessionProvider.select((s) => s.status?.params));
    final time = ref.watch(timeFormatProvider);
    final loadError = ref.watch(vaultSessionProvider.select((s) => s.loadError));
    final lockAfter = ref.watch(vaultLockAfterProvider);
    final availability = ref.watch(biometricAvailabilityProvider).value;
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    // 换了实例（状态回到不知道）：再读一次
    ref.listen(vaultSessionProvider.select((s) => s.phase), (previous, next) {
      if (next == VaultPhase.unknown && previous != VaultPhase.unknown) _load();
    });

    CupertinoListTile row(
      String key,
      IconData icon,
      String title, {
      Widget? additionalInfo,
      Widget? trailing,
      VoidCallback? onTap,
    }) => CupertinoListTile(
      key: Key(key),
      backgroundColor: background,
      leading: Icon(icon, color: primary),
      title: Text(title),
      additionalInfo: additionalInfo,
      trailing: trailing,
      onTap: onTap,
    );

    final List<Widget> children;
    String? footer;
    switch (phase) {
      case VaultPhase.unknown:
        children = [
          if (_loading || loadError == null)
            row(
              'settings-vault-loading',
              LucideIcons.lockKeyhole,
              l10n.settingsVaultLoading,
              trailing: const CupertinoActivityIndicator(),
            )
          else
            row('settings-vault-retry', LucideIcons.circleAlert, l10n.settingsVaultLoadFailed, onTap: _load),
        ];
      case VaultPhase.absent:
        footer = l10n.settingsVaultAbsentFooter;
        children = [
          row(
            'settings-vault-create',
            LucideIcons.lockKeyhole,
            l10n.settingsVaultCreate,
            trailing: const CupertinoListTileChevron(),
            onTap: () => openVault(context, ref),
          ),
        ];
      case VaultPhase.locked || VaultPhase.unlocked:
        final fingerprint =
            availability != null &&
            availability != BiometricAvailability.unsupported &&
            availability != BiometricAvailability.noHardware;
        footer = [
          if (params != null) l10n.settingsVaultDates(time.full(params.createdAt), time.full(params.passwordChangedAt)),
          l10n.settingsVaultFooter,
        ].join('\n');
        children = [
          row(
            'settings-vault-state',
            unlocked ? LucideIcons.lockKeyholeOpen : LucideIcons.lockKeyhole,
            unlocked ? l10n.settingsVaultUnlocked : l10n.settingsVaultLocked,
            trailing: CupertinoButton(
              key: Key(unlocked ? 'settings-vault-lock' : 'settings-vault-unlock'),
              padding: EdgeInsets.zero,
              minimumSize: const Size(44, 32),
              onPressed: unlocked
                  ? () => ref.read(vaultSessionProvider.notifier).lock(VaultLockReason.manual)
                  : () => openVault(context, ref),
              child: Text(unlocked ? l10n.settingsVaultLockNow : l10n.settingsVaultGoUnlock),
            ),
          ),
          if (fingerprint)
            SwitchTile(
              key: const Key('settings-vault-fingerprint-row'),
              switchKey: const Key('settings-vault-fingerprint'),
              backgroundColor: background,
              leading: Icon(LucideIcons.fingerprintPattern, color: primary),
              title: Text(l10n.settingsVaultFingerprint),
              value: device,
              onChanged: _toggling ? null : _toggleFingerprint,
            ),
          row(
            'settings-vault-lock-after',
            LucideIcons.timer,
            l10n.settingsVaultLockAfter,
            additionalInfo: Text(appLockAfterLabel(l10n, lockAfter)),
            trailing: const CupertinoListTileChevron(),
            onTap: () => _pickLockAfter(lockAfter),
          ),
          row(
            'settings-vault-password',
            LucideIcons.keyRound,
            l10n.settingsVaultChangePassword,
            trailing: const CupertinoListTileChevron(),
            onTap: () => context.push('/settings/vault/password'),
          ),
          row(
            'settings-vault-recovery',
            LucideIcons.rotateCcwKey,
            l10n.settingsVaultRegenerate,
            trailing: const CupertinoListTileChevron(),
            onTap: () => context.push('/settings/vault/recovery'),
          ),
        ];
    }
    return CupertinoListSection.insetGrouped(
      key: const Key('settings-vault'),
      header: SectionText.header(l10n.vaultName),
      footer: footer == null ? null : SectionText.footer(footer),
      children: children,
    );
  }
}
