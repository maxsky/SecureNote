// 账号的二维码（M13 阶段 8）：一个账号（条目页的「显示二维码」），或者按列表的顺序逐个看全部（导出页）。
// 二维码里有种子：OTPWard 只给黑白方块，翻到下一个、离开这一页就清零。进来之前已经二次确认过。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../domain/otp/otp_export.dart';
import '../../domain/otp/otp_items.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'otp_add.dart' show OtpUnlockedScope;
import 'qr_view.dart';

/// 列表里显示的顺序：置顶的，没有分组的，再按分组
List<String> otpAccountOrder(OtpListing listing) => [
  for (final entry in listing.pinned) entry.id,
  for (final entry in listing.accounts[''] ?? const <OtpEntry>[]) entry.id,
  for (final group in listing.groups)
    for (final entry in listing.accounts[group.id] ?? const <OtpEntry>[]) entry.id,
];

class OtpQrPage extends ConsumerStatefulWidget {
  const OtpQrPage({super.key, this.id});

  /// 只看这一个；为 null 时逐个看全部
  final String? id;

  @override
  ConsumerState<OtpQrPage> createState() => _OtpQrPageState();
}

class _OtpQrPageState extends ConsumerState<OtpQrPage> {
  late final List<String> _ids = widget.id == null ? otpAccountOrder(ref.read(otpListingProvider)) : [widget.id!];
  int _index = 0;
  QrModules? _qr;
  String? _qrFor;
  bool _failed = false;

  @override
  void dispose() {
    _qr?.dispose();
    super.dispose();
  }

  /// 当前这一个的方块（换了就清掉上一个的）
  QrModules? _current() {
    if (_ids.isEmpty) return null;
    final id = _ids[_index];
    if (_qrFor == id) return _qr;
    _qr?.dispose();
    _qr = null;
    _qrFor = id;
    try {
      _qr = ref.read(otpExporterProvider).accountQr(id);
      _failed = false;
    } on OtpWardException {
      _failed = true;
    }
    return _qr;
  }

  void _go(int delta) => setState(() => _index = (_index + delta).clamp(0, _ids.length - 1));

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final qr = _current();
    final details = _ids.isEmpty ? null : ref.watch(otpDetailsProvider(_ids[_index]));
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return OtpUnlockedScope(
      child: CupertinoPageScaffold(
        key: const Key('otp-qr-page'),
        backgroundColor: CupertinoColors.systemGroupedBackground,
        navigationBar: CupertinoNavigationBar(
          middle: Text(l10n.otpQrTitle),
          leading: CupertinoButton(
            key: const Key('otp-qr-close'),
            padding: EdgeInsets.zero,
            onPressed: () => context.pop(),
            child: Text(l10n.otpRekeyDone),
          ),
        ),
        child: SafeArea(
          child: ListView(
            children: [
              FormGap.top,
              if (details != null) ...[
                Text(
                  details.issuer.isEmpty ? details.accountName : details.issuer,
                  key: const Key('otp-qr-issuer'),
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
                ),
                if (details.issuer.isNotEmpty && details.accountName.isNotEmpty)
                  Text(
                    details.accountName,
                    textAlign: TextAlign.center,
                    style: TextStyle(color: secondary),
                  ),
                FormGap.block,
              ],
              if (qr != null)
                Center(
                  child: QrView(key: Key('otp-qr-$_index'), modules: qr, label: l10n.otpQrLabel, size: 280),
                )
              else if (_failed)
                FormAlert(l10n.otpErrorGeneric),
              if (_ids.length > 1) ...[
                FormGap.block,
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    CupertinoButton(
                      key: const Key('otp-qr-previous'),
                      onPressed: _index > 0 ? () => _go(-1) : null,
                      child: Text(l10n.otpQrPrevious),
                    ),
                    Text(
                      l10n.otpQrCounter(_index + 1, _ids.length),
                      key: const Key('otp-qr-counter'),
                      style: TextStyle(color: secondary, fontFeatures: const [FontFeature.tabularFigures()]),
                    ),
                    CupertinoButton(
                      key: const Key('otp-qr-next'),
                      onPressed: _index < _ids.length - 1 ? () => _go(1) : null,
                      child: Text(l10n.otpQrNext),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
