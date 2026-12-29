// 一个账号（M13 阶段 7）：大字的验证码和倒计时（点一下复制），改发行方、账号名、备注、图标（第 7 步）、分组、置顶，删除（进「最近删除」）。
// 列表里左滑「编辑」、长按进来。更新版本的 App 存的条目只读。上了锁就退出。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/icons/otp_icons.dart';
import '../../domain/otp/otp_items.dart';
import '../../domain/otp/otp_time.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'otp_add.dart';
import 'otp_export_page.dart' show confirmOtpPlain;
import 'otp_groups.dart';
import 'otp_icon.dart';
import 'otp_icon_picker.dart';
import 'otp_list.dart';
import 'otp_verify.dart';

class OtpItemPage extends ConsumerStatefulWidget {
  const OtpItemPage({super.key, required this.id});

  final String id;

  @override
  ConsumerState<OtpItemPage> createState() => _OtpItemPageState();
}

class _OtpItemPageState extends ConsumerState<OtpItemPage> {
  final _issuer = TextEditingController();
  final _account = TextEditingController();
  final _note = TextEditingController();
  OtpItemDetails? _loaded;
  String _group = '';
  String _icon = '';
  bool _pinned = false;
  bool _busy = false;

  @override
  void dispose() {
    _issuer.dispose();
    _account.dispose();
    _note.dispose();
    super.dispose();
  }

  /// 第一次拿到显示字段时填进输入框（之后同步来的改动不覆盖正在改的）
  void _fill(OtpItemDetails details, OtpEntry entry) {
    if (_loaded != null) return;
    _loaded = details;
    _issuer.text = details.issuer;
    _account.text = details.accountName;
    _note.text = details.note;
    _icon = details.icon;
    _group = entry.order.groupId;
    _pinned = entry.order.pinned;
  }

  bool _changed(OtpEntry entry) {
    final d = _loaded;
    if (d == null) return false;
    return _issuer.text.trim() != d.issuer ||
        _account.text.trim() != d.accountName ||
        _note.text != d.note ||
        _icon != d.icon ||
        _group != entry.order.groupId ||
        _pinned != entry.order.pinned;
  }

  Future<void> _save(OtpEntry entry) async {
    final l10n = AppLocalizations.of(context);
    final d = _loaded!;
    setState(() => _busy = true);
    try {
      await ref
          .read(otpEditorProvider)
          .update(
            widget.id,
            OtpEdit(
              issuer: _issuer.text.trim() != d.issuer ? _issuer.text.trim() : null,
              accountName: _account.text.trim() != d.accountName ? _account.text.trim() : null,
              note: _note.text != d.note ? _note.text : null,
              icon: _icon != d.icon ? _icon : null,
              group: _group != entry.order.groupId ? (_group.isEmpty ? null : _group,) : null,
              pinned: _pinned != entry.order.pinned ? _pinned : null,
            ),
          );
      Toast.post(l10n.otpSaved);
      if (mounted) context.pop();
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
      if (mounted) setState(() => _busy = false);
    }
  }

  /// 换种子：扫码、从图片识别、粘贴链接（扫到的链接留在 OTPWard 里，确认后换上），或者手动输入
  Future<void> _replaceSeed() async {
    final l10n = AppLocalizations.of(context);
    final choice = await showCupertinoModalPopup<String>(
      context: context,
      builder: (sheet) => CupertinoActionSheet(
        title: Text(l10n.otpReplaceSeed),
        message: Text(l10n.otpReplaceSeedIntro),
        actions: [
          for (final (key, icon, label) in [
            ('scan', LucideIcons.scanQrCode, l10n.otpAddScan),
            ('image', LucideIcons.image, l10n.otpAddImage),
            ('paste', LucideIcons.clipboardPaste, l10n.otpAddPaste),
            ('manual', LucideIcons.keyboard, l10n.otpAddManual),
          ])
            CupertinoActionSheetAction(
              key: Key('otp-replace-$key'),
              onPressed: () => Navigator.pop(sheet, key),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [Icon(icon, size: 20), const SizedBox(width: 10), Text(label)],
              ),
            ),
        ],
        cancelButton: CupertinoActionSheetAction(onPressed: () => Navigator.pop(sheet), child: Text(l10n.cancel)),
      ),
    );
    if (!mounted || choice == null) return;
    final ward = ref.read(otpWardProvider);
    switch (choice) {
      case 'manual':
        unawaited(context.push('/otp/add/manual?replace=${widget.id}'));
        return;
      case 'scan':
        if (await context.push<bool>('/otp/add/scan?purpose=seed') != true) return;
      case 'image':
        await otpFromImage(context, ref, purpose: OtpScanPurpose.seed);
      case 'paste':
        await otpFromClipboard(context, ref, purpose: OtpScanPurpose.seed);
    }
    if (!mounted || ward.scanKind != OtpWardScanKind.otpauth) return;
    final scanned = ward.scanned();
    final name = [scanned.issuer, scanned.accountName].where((t) => t.isNotEmpty).join(' · ');
    if (!await confirmOtpReplaceSeed(context, scanned: name.isEmpty ? null : name)) {
      ward.scanClear();
      return;
    }
    setState(() => _busy = true);
    try {
      await ref.read(otpEditorProvider).replaceSeedFromScan(widget.id);
      Toast.post(l10n.otpReplaceSeedDone);
    } on OtpWardException catch (error) {
      ward.scanClear();
      Toast.post(error.isUnsupportedOtpauth ? l10n.otpLinkUnsupported : l10n.otpErrorGeneric);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// 显示这个账号的二维码（阶段 8）：先确认，再验证是本人（二维码里有种子）
  Future<void> _showQr() async {
    final l10n = AppLocalizations.of(context);
    if (!await confirmOtpPlain(context, title: l10n.otpExportQrTitle, message: l10n.otpExportQrMessage)) return;
    if (!mounted ||
        !await verifyOtpOwner(
          ref,
          l10n,
          title: l10n.otpExportQrAuthTitle,
          reason: l10n.otpExportQrMessage,
          changes: false,
        )) {
      return;
    }
    if (mounted) unawaited(context.push('/otp/qr?id=${widget.id}'));
  }

  Future<void> _delete() async {
    final l10n = AppLocalizations.of(context);
    final days = ref.read(otpListingProvider).retentionDays;
    final ok = await confirmOtpDelete(context, days);
    if (!ok || !mounted) return;
    try {
      await ref.read(otpEditorProvider).delete(widget.id);
      Toast.post(l10n.otpDeletedToast(days));
      if (mounted) context.pop();
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final entry = ref.watch(otpListingProvider.select((l) => l.byId[widget.id]));
    final details = ref.watch(otpDetailsProvider(widget.id));
    if (entry != null && details != null) _fill(details, entry);
    final readOnly = entry?.readOnly ?? true;
    final settings = details?.settings;
    final changed = entry != null && _changed(entry);

    final body = entry == null
        ? const SizedBox.shrink()
        : ListView(
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            children: [
              if (readOnly) ...[FormGap.top, FormAlert(l10n.otpReadOnly, color: CupertinoColors.systemBlue)],
              if (details != null && settings != null)
                _BigCode(id: widget.id, period: settings.period, digits: settings.digits),
              CupertinoFormSection.insetGrouped(
                children: [
                  OtpTextRow(
                    key: const Key('otp-field-issuer'),
                    label: l10n.otpFieldIssuer,
                    controller: _issuer,
                    placeholder: l10n.otpFieldIssuerPlaceholder,
                    enabled: !readOnly && !_busy,
                    maxLength: 255,
                    onChanged: () => setState(() {}),
                  ),
                  OtpTextRow(
                    key: const Key('otp-field-account'),
                    label: l10n.otpFieldAccount,
                    controller: _account,
                    placeholder: l10n.otpFieldAccountPlaceholder,
                    enabled: !readOnly && !_busy,
                    maxLength: 255,
                    keyboardType: TextInputType.emailAddress,
                    onChanged: () => setState(() {}),
                  ),
                  OtpTextRow(
                    key: const Key('otp-field-note'),
                    label: l10n.otpFieldNote,
                    controller: _note,
                    enabled: !readOnly && !_busy,
                    maxLength: 2000,
                    maxLines: 5,
                    onChanged: () => setState(() {}),
                  ),
                ],
              ),
              if (settings != null)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: formTextInset),
                  child: SectionText.footer(otpSettingsText(l10n, settings)),
                ),
              CupertinoListSection.insetGrouped(
                children: [
                  if (details != null)
                    CupertinoListTile(
                      key: const Key('otp-field-icon'),
                      leading: OtpItemIcon(
                        details: OtpItemDetails(kind: details.kind, issuer: _issuer.text.trim(), icon: _icon),
                        size: 28,
                      ),
                      title: Text(l10n.otpFieldIcon),
                      additionalInfo: Text(
                        otpIconLabel(l10n, ref.watch(otpIconsProvider).value, _issuer.text.trim(), _icon),
                      ),
                      trailing: const CupertinoListTileChevron(),
                      onTap: readOnly || _busy
                          ? null
                          : () async {
                              final choice = await pickOtpIcon(context, issuer: _issuer.text.trim(), current: _icon);
                              if (choice != null && mounted) setState(() => _icon = choice);
                            },
                    ),
                  CupertinoListTile(
                    key: const Key('otp-field-group'),
                    // 和上下两行一样带图标，文字对齐
                    leading: const Icon(LucideIcons.folder),
                    title: Text(l10n.otpFieldGroup),
                    additionalInfo: Text(
                      _group.isEmpty ? l10n.otpNoGroup : ref.watch(otpDetailsProvider(_group))?.groupName ?? '',
                    ),
                    trailing: const CupertinoListTileChevron(),
                    onTap: readOnly || _busy
                        ? null
                        : () async {
                            final choice = await pickOtpGroup(context, ref, current: _group);
                            if (choice != null) setState(() => _group = choice.$1 ?? '');
                          },
                  ),
                  SwitchTile(
                    key: const Key('otp-field-pinned'),
                    leading: const Icon(LucideIcons.pin),
                    title: Text(l10n.otpPinSwitch),
                    value: _pinned,
                    onChanged: readOnly || _busy ? null : (v) => setState(() => _pinned = v),
                  ),
                ],
              ),
              if (details?.needsRebind == true) ...[
                FormAlert(l10n.otpRebindHint, key: const Key('otp-item-rebind'), color: CupertinoColors.systemOrange),
                FormGap.block,
              ],
              if (isCloudflare(_issuer.text)) ...[
                FormAlert(l10n.otpCloudflareWarning, color: CupertinoColors.systemOrange),
                FormGap.block,
              ],
              // 换种子（到网站重新绑定之后，阶段 8）：名字、分组不变，「建议重新绑定」的标记去掉
              if (!readOnly && entry.isAccount)
                FormLink(
                  key: const Key('otp-item-replace'),
                  icon: LucideIcons.keyRound,
                  label: l10n.otpReplaceSeed,
                  onPressed: _busy ? null : _replaceSeed,
                ),
              if (!readOnly && entry.isAccount)
                FormLink(
                  key: const Key('otp-item-qr'),
                  icon: LucideIcons.qrCode,
                  label: l10n.otpItemShowQr,
                  onPressed: _busy ? null : _showQr,
                ),
              if (!readOnly)
                FormLink(
                  key: const Key('otp-item-delete'),
                  label: l10n.otpDelete,
                  destructive: true,
                  onPressed: _busy ? null : _delete,
                ),
              FormGap.block,
            ],
          );

    return OtpUnlockedScope(
      child: CupertinoPageScaffold(
        key: const Key('otp-item'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(
          middle: Text(details == null ? l10n.otpItemTitle : otpTitle(l10n, details)),
          trailing: readOnly
              ? null
              : CupertinoButton(
                  key: const Key('otp-item-save'),
                  padding: EdgeInsets.zero,
                  onPressed: changed && !_busy ? () => _save(entry) : null,
                  child: Text(l10n.otpSave),
                ),
        ),
        child: SafeArea(child: body),
      ),
    );
  }
}

/// 大字的验证码：点一下复制，藏着的同时显示出来（30 秒后藏回去）
class _BigCode extends ConsumerWidget {
  const _BigCode({required this.id, required this.period, required this.digits});

  final String id;
  final int period;
  final int digits;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final shown = ref.watch(otpCodeShownProvider(id));
    final now = shown ? ref.watch(otpClockProvider) : 0;
    final code = shown ? ref.watch(otpCodeProvider(id, now ~/ period)) : null;
    final remaining = period - now % period;
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(formInset, 20, formInset, 12),
      child: PressableRow(
        onTap: () => unawaited(revealAndCopy(ref, l10n, id, period)),
        child: Semantics(
          button: true,
          hint: shown ? l10n.otpCopyHint : l10n.otpRevealHint,
          child: Column(
            children: [
              Text(
                shown
                    ? (code != null
                          ? spacedCode(code)
                          : ref.watch(otpClockOffsetProvider.select((t) => t.source == OtpTimeSource.pending))
                          ? l10n.otpTimeSyncingShort
                          : '')
                    : spacedCode('•' * digits),
                key: const Key('otp-item-code'),
                style: TextStyle(
                  fontSize: 40,
                  fontWeight: FontWeight.w600,
                  color: shown
                      ? CupertinoTheme.of(context).primaryColor
                      : CupertinoColors.tertiaryLabel.resolveFrom(context),
                  fontFeatures: const [FontFeature.tabularFigures()],
                  letterSpacing: 2,
                ),
              ),
              const SizedBox(height: 8),
              if (shown)
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    OtpCountdown(remaining: remaining, period: period, size: 16),
                    const SizedBox(width: 6),
                    Text(l10n.otpSecondsLeft(remaining), style: TextStyle(fontSize: 13, color: secondary)),
                  ],
                )
              else
                Text(l10n.otpTapToReveal, style: TextStyle(fontSize: 13, color: secondary)),
            ],
          ),
        ),
      ),
    );
  }
}
