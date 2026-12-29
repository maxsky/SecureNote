// 添加账号（M13 阶段 7，docs/20-otp-authenticator-plan.md 第 3、6 节）：右上角的「+」→ 扫描二维码（otp_scan_page.dart）、
// 从图片识别、粘贴链接、手动输入、从文件导入（阶段 8）。相机画面、图片、剪贴板的内容由 Kotlin 直接交给 OTPWard，Dart 只拿到「是什么」和
// 发行方、账号名；种子不出 Rust。
// 手动输入用 App 自带的键盘（QWERTY 排列，Base32 里没有的 0、1、8、9 灰着），按下的字符直接进 OTPWard 的输入缓冲区。
// 发行方是 Cloudflare 时提醒另外保存它的备用恢复码（第 8 节）。上了锁就退出这些页面，扫到的、输到一半的都清掉。
// 加之前按种子查重（D55，和导入同一套，在 OTPWard 里比）：扫到、粘贴、从图片认出的，确认页一打开就查；手动输入的点「添加」时查。
// 同一个种子已经有了就不加，提示「已经有了」，给一个按钮打开那一条。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/otp_platform.dart';
import '../../core/ui/app_dialog.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_items.dart';
import '../../domain/otp/otp_session.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'glyphs.dart';
import 'otp_groups.dart';
import 'otp_icon.dart';
import 'otp_list.dart';
import 'recovery_keyboard.dart';

/// 验证码器上了锁（或者不在了）就离开这一页，回到「验证码」标签
class OtpUnlockedScope extends ConsumerWidget {
  const OtpUnlockedScope({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.listen(otpSessionProvider.select((s) => s.phase), (_, phase) {
      if (phase != OtpPhase.unlocked && context.mounted) context.go('/otp');
    });
    return child;
  }
}

/// 「+」：几种添加的办法
Future<void> showOtpAddMenu(BuildContext context, WidgetRef ref) async {
  final l10n = AppLocalizations.of(context);
  final choice = await showCupertinoModalPopup<String>(
    context: context,
    builder: (sheet) => CupertinoActionSheet(
      title: Text(l10n.otpAdd),
      actions: [
        for (final (key, icon, label) in [
          ('scan', LucideIcons.scanQrCode, l10n.otpAddScan),
          ('image', LucideIcons.image, l10n.otpAddImage),
          ('paste', LucideIcons.clipboardPaste, l10n.otpAddPaste),
          ('manual', LucideIcons.keyboard, l10n.otpAddManual),
          ('import', LucideIcons.fileInput, l10n.otpAddImport),
        ])
          CupertinoActionSheetAction(
            key: Key('otp-add-$key'),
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
  if (!context.mounted) return;
  switch (choice) {
    case 'scan':
      unawaited(context.push('/otp/add/scan'));
    case 'image':
      await otpFromImage(context, ref);
    case 'paste':
      await otpFromClipboard(context, ref);
    case 'manual':
      unawaited(context.push('/otp/add/manual'));
    case 'import':
      unawaited(context.push('/otp/import'));
  }
}

/// 扫码是为了什么：添加账号（扫到什么都认），导入里扫 Google Authenticator 的导出码，授权新手机里扫换手机的码，
/// 给已有的账号换种子（只认一个账号的链接）
enum OtpScanPurpose {
  add,
  import,
  transfer,
  seed;

  static OtpScanPurpose parse(String? value) => values.asNameMap()[value] ?? add;
}

/// [purpose] 要不要 [kind] 这一种
bool otpScanAccepts(OtpScanPurpose purpose, OtpWardScanKind kind) => switch ((purpose, kind)) {
  (_, OtpWardScanKind.none) => false,
  (OtpScanPurpose.add, _) => true,
  (OtpScanPurpose.import, final kind) => kind != OtpWardScanKind.transfer,
  (OtpScanPurpose.transfer, final kind) => kind == OtpWardScanKind.transfer,
  (OtpScanPurpose.seed, final kind) => kind == OtpWardScanKind.otpauth,
};

/// 扫到、粘贴的是什么（阶段 8）：
/// - 添加账号：一个账号的链接去确认页，导出码去导入页，换手机的码去授权页（[replace]：从扫码页来的，替换掉扫码页）；
/// - 导入：链接、导出码交回导入页（返回 true，扫到的留在 OTPWard 里）；换手机的码说明一下、清掉；
/// - 授权新手机：换手机的码去授权页；别的说明一下、清掉；
/// - 换种子：一个账号的链接留在 OTPWard 里交回条目页（扫码页返回 true）；别的说明一下、清掉。
/// 换手机的码只认相机扫到的（[camera]）：粘贴、从图片认出的说明一下、清掉。换手机靠的是旧手机当面扫新手机的屏幕，
/// 码经剪贴板、图片过来就可能是别人远程发来的（安全审查 A-3）。
/// 返回 false 时扫码页接着扫
bool otpAfterScan(
  BuildContext context,
  WidgetRef ref,
  OtpWardScanKind kind, {
  bool replace = false,
  bool camera = false,
  OtpScanPurpose purpose = OtpScanPurpose.add,
}) {
  final l10n = AppLocalizations.of(context);
  final ward = ref.read(otpWardProvider);
  void go(String location) {
    if (replace) {
      context.pushReplacement(location);
    } else {
      unawaited(context.push(location));
    }
  }

  bool refuse(String text) {
    ward.scanClear();
    Toast.post(text);
    return false;
  }

  switch ((purpose, kind)) {
    case (_, OtpWardScanKind.none):
      return false;
    case (_, OtpWardScanKind.transfer) when !camera:
      return refuse(l10n.otpTransferCameraOnly);
    case (OtpScanPurpose.import, OtpWardScanKind.otpauth || OtpWardScanKind.migration):
      if (replace) context.pop(true);
      return true;
    case (OtpScanPurpose.import, OtpWardScanKind.transfer):
      return refuse(l10n.otpImportErrorScan);
    case (OtpScanPurpose.transfer, OtpWardScanKind.otpauth || OtpWardScanKind.migration):
      return refuse(l10n.otpSendBadCode);
    case (OtpScanPurpose.seed, OtpWardScanKind.otpauth):
      if (replace) context.pop(true);
      return true;
    case (OtpScanPurpose.seed, _):
      return refuse(l10n.otpSeedNotLink);
    case (_, OtpWardScanKind.transfer):
      go('/otp/transfer/send');
    case (_, OtpWardScanKind.migration):
      go('/otp/import?scanned=1');
    case (_, OtpWardScanKind.otpauth):
      go('/otp/add/scanned');
  }
  return true;
}

/// OTPWard 的错误码（docs：otpward.h）
const _errOtpauth = 26;
const _errTooLarge = 32;
const _errScan = 41;

/// 粘贴：剪贴板的文字由 Kotlin 直接交给 OTPWard，认出来的按 [purpose] 处理（[otpAfterScan]）
Future<void> otpFromClipboard(
  BuildContext context,
  WidgetRef ref, {
  OtpScanPurpose purpose = OtpScanPurpose.add,
}) async {
  final l10n = AppLocalizations.of(context);
  final int? status;
  try {
    status = await ref.read(otpPlatformProvider).pasteScan();
  } catch (_) {
    Toast.post(l10n.otpErrorGeneric);
    return;
  }
  if (!context.mounted) return;
  switch (status) {
    case null:
      Toast.post(l10n.otpPasteEmpty);
    case 0:
      otpAfterScan(context, ref, ref.read(otpWardProvider).scanKind, purpose: purpose);
    // 太长的（超过二维码能装的）同样不是验证码的链接
    case _errScan || _errTooLarge:
      Toast.post(l10n.otpPasteUnknown);
    case _errOtpauth:
      Toast.post(l10n.otpLinkUnsupported);
    default:
      Toast.post(l10n.otpErrorGeneric);
  }
}

/// 从图片识别。选图片的系统界面开着时离开 App 不算（不上锁，最长 15 分钟，OtpSession.whileAway）。
/// [replace]：从扫码页来的，认出来后下一页替换掉扫码页
Future<void> otpFromImage(
  BuildContext context,
  WidgetRef ref, {
  bool replace = false,
  OtpScanPurpose purpose = OtpScanPurpose.add,
}) async {
  final l10n = AppLocalizations.of(context);
  final platform = ref.read(otpPlatformProvider);
  final int? fd;
  try {
    fd = await ref.read(otpSessionProvider.notifier).whileAway(platform.pickImage);
  } catch (_) {
    Toast.post(l10n.otpErrorGeneric);
    return;
  }
  if (fd == null || !context.mounted) return;
  try {
    otpAfterScan(context, ref, ref.read(otpWardProvider).scanImage(fd), replace: replace, purpose: purpose);
  } on OtpWardException catch (error) {
    Toast.post(
      error.isNoCode
          ? l10n.otpImageNoCode
          : error.isBadImage
          ? l10n.otpImageBad
          : error.isUnknownScan
          ? l10n.otpImageUnknown
          : error.isUnsupportedOtpauth
          ? l10n.otpLinkUnsupported
          : l10n.otpErrorGeneric,
    );
  }
}

String _algorithmName(OtpWardAlgorithm algorithm) => switch (algorithm) {
  OtpWardAlgorithm.sha1 => 'SHA-1',
  OtpWardAlgorithm.sha256 => 'SHA-256',
  OtpWardAlgorithm.sha512 => 'SHA-512',
};

String otpSettingsText(AppLocalizations l10n, OtpWardSettings settings) =>
    l10n.otpSettingsSummary(_algorithmName(settings.algorithm), settings.digits, settings.period);

/// 表单里的一行输入框：左边标签，右边输入框。不让输入法记下来学习（发行方、账号名也算验证码器的隐私）
class OtpTextRow extends StatelessWidget {
  const OtpTextRow({
    super.key,
    required this.label,
    required this.controller,
    this.placeholder,
    this.enabled = true,
    this.maxLength,
    this.maxLines = 1,
    this.keyboardType,
    this.textInputAction,
    this.onChanged,
  });

  final String label;
  final TextEditingController controller;
  final String? placeholder;
  final bool enabled;
  final int? maxLength;
  final int maxLines;
  final TextInputType? keyboardType;
  final TextInputAction? textInputAction;
  final VoidCallback? onChanged;

  @override
  Widget build(BuildContext context) => CupertinoFormRow(
    prefix: SizedBox(width: 96, child: Text(label)),
    padding: const EdgeInsetsDirectional.fromSTEB(20, 6, 6, 6),
    child: CupertinoTextField.borderless(
      controller: controller,
      placeholder: placeholder,
      enabled: enabled,
      maxLength: maxLength,
      minLines: 1,
      maxLines: maxLines,
      keyboardType: keyboardType,
      textInputAction: textInputAction,
      autocorrect: false,
      enableSuggestions: false,
      enableIMEPersonalizedLearning: false,
      onChanged: (_) => onChanged?.call(),
    ),
  );
}

/// 发行方、账号名两个输入框（系统输入法，不让它学习）
class _NameFields extends StatelessWidget {
  const _NameFields({required this.issuer, required this.account, required this.onChanged, this.enabled = true});

  final TextEditingController issuer;
  final TextEditingController account;
  final VoidCallback onChanged;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return CupertinoFormSection.insetGrouped(
      children: [
        OtpTextRow(
          key: const Key('otp-field-issuer'),
          label: l10n.otpFieldIssuer,
          controller: issuer,
          placeholder: l10n.otpFieldIssuerPlaceholder,
          enabled: enabled,
          maxLength: 255,
          textInputAction: TextInputAction.next,
          onChanged: onChanged,
        ),
        OtpTextRow(
          key: const Key('otp-field-account'),
          label: l10n.otpFieldAccount,
          controller: account,
          placeholder: l10n.otpFieldAccountPlaceholder,
          enabled: enabled,
          maxLength: 255,
          keyboardType: TextInputType.emailAddress,
          onChanged: onChanged,
        ),
      ],
    );
  }
}

/// 分组那一行：点了选分组
class _GroupRow extends ConsumerWidget {
  const _GroupRow({required this.groupId, required this.onChanged, this.enabled = true});

  final String groupId;
  final ValueChanged<String> onChanged;
  final bool enabled;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final name = groupId.isEmpty ? l10n.otpNoGroup : ref.watch(otpDetailsProvider(groupId))?.groupName ?? '';
    return CupertinoListSection.insetGrouped(
      children: [
        CupertinoListTile(
          key: const Key('otp-field-group'),
          title: Text(l10n.otpFieldGroup),
          additionalInfo: Text(name),
          trailing: const CupertinoListTileChevron(),
          onTap: !enabled
              ? null
              : () async {
                  final choice = await pickOtpGroup(context, ref, current: groupId);
                  if (choice != null) onChanged(choice.$1 ?? '');
                },
        ),
      ],
    );
  }
}

/// 导航栏右上角的「添加」（下面可能是自带的键盘，主按钮放在页面里会被挡住）；忙的时候转圈
class _AddButton extends StatelessWidget {
  const _AddButton({required this.busy, required this.onPressed, this.label});

  final bool busy;
  final VoidCallback? onPressed;

  /// 不是「添加」时的字（换种子是「更换」）
  final String? label;

  @override
  Widget build(BuildContext context) => busy
      ? const CupertinoActivityIndicator()
      : CupertinoButton(
          key: const Key('otp-add-submit'),
          padding: EdgeInsets.zero,
          onPressed: onPressed,
          child: Text(
            label ?? AppLocalizations.of(context).otpAddSubmit,
            style: const TextStyle(fontWeight: FontWeight.w600),
          ),
        );
}

/// 种子相同的那一条怎么称呼（和列表里那一行的标题一样）
String _existingName(WidgetRef ref, AppLocalizations l10n, String id) {
  final details = ref.read(otpDetailsProvider(id));
  return details == null ? l10n.otpNoIssuer : otpTitle(l10n, details);
}

/// 打开已经有的那一条（条目详情），添加页不留
void _openExisting(BuildContext context, String id) => context.go('/otp/item/$id');

/// 扫到的账号已经有了：说明一句，下面是已经有的那一条（图标、名字），再给一个按钮打开它
class _Duplicate extends ConsumerWidget {
  const _Duplicate({required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final details = ref.watch(otpDetailsProvider(id));
    final title = details == null ? l10n.otpNoIssuer : otpTitle(l10n, details);
    final account = details?.accountName ?? '';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FormGap.top,
        FormAlert(l10n.otpDuplicateAlert, key: const Key('otp-duplicate'), color: CupertinoColors.systemOrange),
        FormGap.block,
        FormCard(
          children: [
            // 和列表里那一行一样的排法，只是看，不能点（打开用下面的按钮）
            Padding(
              key: const Key('otp-duplicate-item'),
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: Row(
                children: [
                  OtpItemIcon(details: details),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                        ),
                        if (account.isNotEmpty && account != title) ...[
                          const SizedBox(height: 2),
                          Text(
                            account,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 13, color: CupertinoColors.secondaryLabel.resolveFrom(context)),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        FormGap.button,
        PrimaryButton(
          key: const Key('otp-duplicate-open'),
          label: l10n.otpDuplicateOpen,
          padding: EdgeInsets.zero,
          onPressed: () => _openExisting(context, id),
        ),
        FormGap.block,
      ],
    );
  }
}

/// 手动输入的密钥已经有了：说明是哪一条，可以打开它；关掉对话框留在这一页（可以改密钥）
Future<void> _showDuplicate(BuildContext context, WidgetRef ref, String id) async {
  final l10n = AppLocalizations.of(context);
  final open = await showCupertinoDialog<bool>(
    context: context,
    builder: (dialog) => AppDialog(
      key: const Key('otp-duplicate'),
      title: Text(l10n.otpDuplicateTitle),
      content: Text(l10n.otpDuplicateMessage(_existingName(ref, l10n, id))),
      actions: [
        AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.ok)),
        AppDialogAction(
          key: const Key('otp-duplicate-open'),
          isDefaultAction: true,
          onPressed: () => Navigator.pop(dialog, true),
          child: Text(l10n.otpDuplicateOpen),
        ),
      ],
    ),
  );
  if (open == true && context.mounted) _openExisting(context, id);
}

/// 扫到、粘贴了一个账号的链接：确认（发行方、账号名可以改），选分组，添加
class OtpScannedPage extends ConsumerStatefulWidget {
  const OtpScannedPage({super.key});

  @override
  ConsumerState<OtpScannedPage> createState() => _OtpScannedPageState();
}

class _OtpScannedPageState extends ConsumerState<OtpScannedPage> {
  final _issuer = TextEditingController();
  final _account = TextEditingController();
  late final OtpWardPort _ward = ref.read(otpWardProvider);
  OtpWardSettings? _settings;
  String _group = '';
  bool _busy = false;
  bool _added = false;

  /// 正在按种子查重；查完之前不能加
  bool _checking = true;

  /// 种子相同、已经有了的那一条
  String? _existing;

  @override
  void initState() {
    super.initState();
    try {
      final scanned = _ward.scanned();
      _issuer.text = scanned.issuer;
      _account.text = scanned.accountName;
      _settings = scanned.settings;
    } on OtpWardException {
      _settings = null;
    }
    if (_settings != null) unawaited(_check());
  }

  Future<void> _check() async {
    String? existing;
    try {
      existing = await ref.read(otpEditorProvider).sameSeed(OtpSeedSource.scanned);
    } on OtpWardException {
      // 查不了（正好上了锁时这一页会退出）：当作没有重复，加的时候有问题照样会提示
      existing = null;
    }
    if (mounted) {
      setState(() {
        _existing = existing;
        _checking = false;
      });
    }
  }

  @override
  void dispose() {
    // 没添加就离开：扫到的清掉
    if (!_added) _ward.scanClear();
    _issuer.dispose();
    _account.dispose();
    super.dispose();
  }

  Future<void> _add() async {
    final l10n = AppLocalizations.of(context);
    setState(() => _busy = true);
    try {
      await ref
          .read(otpEditorProvider)
          .addFromScan(issuer: _issuer.text.trim(), accountName: _account.text.trim(), groupId: _group);
      _added = true;
      Toast.post(l10n.otpAdded);
      if (mounted) context.pop();
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final settings = _settings;
    final existing = _existing;
    return OtpUnlockedScope(
      child: CupertinoPageScaffold(
        key: const Key('otp-scanned'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(
          leading: CupertinoButton(
            key: const Key('otp-add-cancel'),
            padding: EdgeInsets.zero,
            onPressed: () => context.pop(),
            child: Text(l10n.cancel),
          ),
          middle: Text(l10n.otpAddTitle),
          trailing: _AddButton(busy: _busy, onPressed: settings == null || _checking || existing != null ? null : _add),
        ),
        child: SafeArea(
          child: ListView(
            children: [
              if (settings == null) ...[
                FormGap.top,
                FormAlert(l10n.otpErrorGeneric),
              ] else if (existing != null)
                _Duplicate(id: existing)
              else ...[
                _NameFields(issuer: _issuer, account: _account, enabled: !_busy, onChanged: () => setState(() {})),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: formTextInset),
                  child: SectionText.footer(otpSettingsText(l10n, settings)),
                ),
                _GroupRow(groupId: _group, enabled: !_busy, onChanged: (id) => setState(() => _group = id)),
                if (isCloudflare(_issuer.text)) ...[
                  FormGap.block,
                  FormAlert(
                    l10n.otpCloudflareWarning,
                    key: const Key('otp-cloudflare'),
                    color: CupertinoColors.systemOrange,
                  ),
                ],
                FormGap.block,
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// 手动输入：发行方、账号名用系统输入法；密钥用 App 自带的键盘，直接进 OTPWard
class OtpManualPage extends ConsumerStatefulWidget {
  const OtpManualPage({super.key, this.replaceId});

  /// 给这个账号换种子（阶段 8，到网站重新绑定之后）：只输密钥和算法这些，名字、分组不变
  final String? replaceId;

  @override
  ConsumerState<OtpManualPage> createState() => _OtpManualPageState();
}

class _OtpManualPageState extends ConsumerState<OtpManualPage> {
  final _issuer = TextEditingController();
  final _account = TextEditingController();
  late final OtpWardPort _ward = ref.read(otpWardProvider);

  /// 回显：画的时候从 OTPWard 的输入缓冲区逐个取（Dart 里不另存）
  static final _base32 = GlyphIndex(base32Alphabet);
  final _echoChanged = ValueNotifier(0);
  int _typed = 0;
  bool _keyboard = true;
  bool _invalid = false;
  bool _busy = false;
  OtpWardAlgorithm _algorithm = OtpWardAlgorithm.sha1;
  int _digits = 6;
  int _period = 30;
  String _group = '';

  @override
  void initState() {
    super.initState();
    _ward.inputClear();
    // 换种子：算法、位数、周期先照原来的
    if (widget.replaceId case final id?) {
      if (ref.read(otpDetailsProvider(id))?.settings case final settings?) {
        _algorithm = settings.algorithm;
        _digits = settings.digits;
        _period = settings.period;
      }
    }
  }

  @override
  void dispose() {
    _ward.inputClear();
    _echoChanged.dispose();
    _issuer.dispose();
    _account.dispose();
    super.dispose();
  }

  void _key(int index) {
    if (_typed >= 256 || _busy) return;
    _ward.inputPush(base32Alphabet.codeUnitAt(index));
    _typed++;
    _echoChanged.value++;
    setState(() => _invalid = false);
  }

  void _backspace() {
    if (_typed == 0 || _busy) return;
    _ward.inputPop();
    _typed--;
    _echoChanged.value++;
    setState(() => _invalid = false);
  }

  void _showKeyboard() {
    FocusScope.of(context).unfocus();
    setState(() => _keyboard = true);
  }

  Future<void> _add() async {
    final l10n = AppLocalizations.of(context);
    if (widget.replaceId case final id?) {
      await _replace(l10n, id);
      return;
    }
    setState(() => _busy = true);
    try {
      final editor = ref.read(otpEditorProvider);
      // 同一个密钥已经有了：不加（D55）
      if (await editor.sameSeed(OtpSeedSource.typed) case final existing?) {
        if (!mounted) return;
        setState(() => _busy = false);
        await _showDuplicate(context, ref, existing);
        return;
      }
      await editor.addFromInput(
        issuer: _issuer.text.trim(),
        accountName: _account.text.trim(),
        settings: OtpWardSettings(algorithm: _algorithm, digits: _digits, period: _period),
        groupId: _group,
      );
      Toast.post(l10n.otpAdded);
      if (mounted) context.pop();
    } on OtpWardException catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _invalid = !error.isLocked;
      });
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
      if (mounted) setState(() => _busy = false);
    }
  }

  /// 换种子：先确认，再换（名字、分组不变，「建议重新绑定」的标记去掉）
  Future<void> _replace(AppLocalizations l10n, String id) async {
    if (!await confirmOtpReplaceSeed(context)) return;
    setState(() => _busy = true);
    try {
      await ref
          .read(otpEditorProvider)
          .replaceSeedFromInput(id, OtpWardSettings(algorithm: _algorithm, digits: _digits, period: _period));
      Toast.post(l10n.otpReplaceSeedDone);
      if (mounted) context.pop();
    } on OtpWardException catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _invalid = !error.isLocked;
      });
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final replacing = widget.replaceId != null;
    final at = _base32.typed(_ward, _typed);

    Widget segmented<T extends Object>(Key key, T value, Map<T, String> options, ValueChanged<T> onChanged) =>
        CupertinoSlidingSegmentedControl<T>(
          key: key,
          groupValue: value,
          children: {for (final e in options.entries) e.key: Text(e.value)},
          onValueChanged: (v) {
            if (v != null && !_busy) onChanged(v);
          },
        );

    final form = ListView(
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      children: [
        if (replacing) ...[
          FormGap.top,
          FormNote(l10n.otpReplaceSeedIntro),
        ] else
          _NameFields(
            issuer: _issuer,
            account: _account,
            enabled: !_busy,
            onChanged: () => setState(() => _keyboard = false),
          ),
        CupertinoListSection.insetGrouped(
          header: SectionText.header(l10n.otpFieldSecret),
          footer: SectionText.footer(l10n.otpSecretHint),
          children: [
            GestureDetector(
              key: const Key('otp-field-secret'),
              behavior: HitTestBehavior.opaque,
              onTap: _showKeyboard,
              child: Semantics(
                button: true,
                label: l10n.otpFieldSecret,
                value: l10n.otpSecretTyped(_typed),
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.fromLTRB(20, 12, 16, 12),
                  child: ExcludeSemantics(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (_typed == 0)
                          Text(
                            l10n.otpFieldSecret,
                            style: TextStyle(color: CupertinoColors.placeholderText.resolveFrom(context)),
                          )
                        else
                          Wrap(
                            spacing: 10,
                            runSpacing: 6,
                            children: [
                              for (var from = 0; from < _typed; from += 4)
                                GlyphRun(
                                  alphabet: base32Alphabet,
                                  at: at,
                                  from: from,
                                  count: (_typed - from).clamp(0, 4),
                                  repaint: _echoChanged,
                                ),
                            ],
                          ),
                        const SizedBox(height: 4),
                        Text(
                          l10n.otpSecretTyped(_typed),
                          key: const Key('otp-secret-typed'),
                          style: TextStyle(fontSize: 12, color: secondary),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
        if (_invalid) ...[FormAlert(l10n.otpSecretInvalid, key: const Key('otp-secret-invalid')), FormGap.block],
        CupertinoListSection.insetGrouped(
          header: SectionText.header(l10n.otpAdvanced),
          children: [
            for (final (label, control) in [
              (
                l10n.otpAlgorithm,
                segmented(const Key('otp-algorithm'), _algorithm, {
                  for (final a in OtpWardAlgorithm.values) a: _algorithmName(a),
                }, (v) => setState(() => _algorithm = v)),
              ),
              (
                l10n.otpDigits,
                segmented(const Key('otp-digits'), _digits, {
                  6: '6',
                  7: '7',
                  8: '8',
                }, (v) => setState(() => _digits = v)),
              ),
              (
                l10n.otpPeriod,
                segmented(const Key('otp-period'), _period, {
                  30: l10n.otpPeriodSeconds(30),
                  60: l10n.otpPeriodSeconds(60),
                }, (v) => setState(() => _period = v)),
              ),
            ])
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                child: Row(
                  children: [
                    SizedBox(width: 72, child: Text(label)),
                    Expanded(child: control),
                  ],
                ),
              ),
          ],
        ),
        if (!replacing) _GroupRow(groupId: _group, enabled: !_busy, onChanged: (id) => setState(() => _group = id)),
        if (!replacing && isCloudflare(_issuer.text)) ...[
          FormGap.block,
          FormAlert(l10n.otpCloudflareWarning, key: const Key('otp-cloudflare'), color: CupertinoColors.systemOrange),
        ],
        FormGap.block,
      ],
    );

    return OtpUnlockedScope(
      child: CupertinoPageScaffold(
        key: const Key('otp-manual'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(
          leading: CupertinoButton(
            key: const Key('otp-add-cancel'),
            padding: EdgeInsets.zero,
            onPressed: () => context.pop(),
            child: Text(l10n.cancel),
          ),
          middle: Text(replacing ? l10n.otpReplaceSeed : l10n.otpManualTitle),
          trailing: _AddButton(
            busy: _busy,
            label: replacing ? l10n.otpReplaceSeedSubmit : null,
            onPressed: _typed == 0 ? null : _add,
          ),
        ),
        child: SafeArea(
          child: Column(
            children: [
              Expanded(child: form),
              if (_keyboard && MediaQuery.viewInsetsOf(context).bottom == 0)
                Padding(
                  padding: const EdgeInsets.only(top: 6, bottom: 6),
                  child: RecoveryKeyboard(
                    alphabet: base32Alphabet,
                    onKey: _key,
                    onBackspace: _backspace,
                    backspaceLabel: l10n.otpKeyBackspace,
                    enabled: !_busy,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 换种子之前确认（阶段 8）：[scanned] 是扫到、粘贴的链接里的发行方和账号名，写出来免得换错
Future<bool> confirmOtpReplaceSeed(BuildContext context, {String? scanned}) async {
  final l10n = AppLocalizations.of(context);
  final ok = await showCupertinoDialog<bool>(
    context: context,
    builder: (dialog) => AppDialog(
      title: Text(l10n.otpReplaceSeedTitle),
      content: Text([if (scanned != null) l10n.otpReplaceSeedScanned(scanned), l10n.otpReplaceSeedMessage].join('\n')),
      actions: [
        AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancel)),
        AppDialogAction(
          key: const Key('otp-replace-confirm'),
          isDestructiveAction: true,
          onPressed: () => Navigator.pop(dialog, true),
          child: Text(l10n.otpReplaceSeedSubmit),
        ),
      ],
    ),
  );
  return ok == true;
}
