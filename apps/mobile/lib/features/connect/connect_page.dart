// 连接实例：输入地址（和「高级」里的 Cloudflare Access 服务令牌），读 meta、检查能不能用，过了再去输入主密码
// （docs/15-mobile-client.md 第 3、3.1 节）。还没有登记任何实例时这是首屏。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/app_info.dart';
import '../../core/ui/help_link.dart';
import '../../core/ui/ui_kit.dart';
import '../../data/instances/instance_store.dart';
import '../../domain/instances/connect_service.dart';
import '../../domain/instances/instances_controller.dart';
import '../../l10n/app_localizations.dart';
import 'connect_texts.dart';
import 'login_page.dart';

class ConnectPage extends ConsumerStatefulWidget {
  const ConnectPage({super.key});

  @override
  ConsumerState<ConnectPage> createState() => _ConnectPageState();
}

class _ConnectPageState extends ConsumerState<ConnectPage> {
  final _address = TextEditingController();
  final _clientId = TextEditingController();
  final _clientSecret = TextEditingController();
  bool _advanced = false;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _address.dispose();
    _clientId.dispose();
    _clientSecret.dispose();
    super.dispose();
  }

  Future<void> _next() async {
    final l10n = AppLocalizations.of(context);
    final clientId = _clientId.text.trim();
    final clientSecret = _clientSecret.text.trim();
    if (clientId.isEmpty != clientSecret.isEmpty) {
      setState(() {
        _advanced = true;
        _error = l10n.connectAccessIncomplete;
      });
      return;
    }
    final access = clientId.isEmpty ? null : AccessToken(clientId, clientSecret);
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    final outcome = await ref
        .read(connectServiceProvider)
        .probe(
          _address.text,
          access: access,
          registered: {for (final record in ref.read(instancesProvider).records) record.id},
        );
    if (!mounted) return;
    switch (outcome) {
      case ProbeOk():
        setState(() => _busy = false);
        context.push('/connect/login', extra: LoginTarget.fresh(outcome, access));
      case ProbeFailed(:final failure):
        setState(() {
          _busy = false;
          _error = describeProbeFailure(l10n, failure);
          // 被 Access 挡住时把「高级」展开，填令牌的地方就在眼前
          if (failure == ProbeFailure.accessRequired || failure == ProbeFailure.accessRejected) _advanced = true;
        });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final first = ref.watch(instancesProvider.select((s) => s.records.isEmpty));
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      child: CustomScrollView(
        slivers: [
          CupertinoSliverNavigationBar(largeTitle: Text(l10n.connectTitle)),
          SliverSafeArea(
            top: false,
            sliver: SliverList.list(
              children: [
                if (first)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
                    child: Text(l10n.connectIntro, style: TextStyle(fontSize: 15, height: 1.45, color: secondary)),
                  ),
                CupertinoFormSection.insetGrouped(
                  header: Text(l10n.connectAddressLabel),
                  footer: Text(l10n.connectAddressFooter),
                  children: [
                    CupertinoTextFormFieldRow(
                      key: const Key('connect-address'),
                      controller: _address,
                      placeholder: l10n.connectAddressPlaceholder,
                      keyboardType: TextInputType.url,
                      autocorrect: false,
                      enableSuggestions: false,
                      textInputAction: TextInputAction.go,
                      enabled: !_busy,
                      onFieldSubmitted: (_) => _next(),
                    ),
                  ],
                ),
                CupertinoListSection.insetGrouped(
                  children: [
                    CupertinoListTile(
                      key: const Key('connect-advanced'),
                      backgroundColor: CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context),
                      title: Text(l10n.connectAdvanced),
                      trailing: Icon(_advanced ? LucideIcons.chevronUp : LucideIcons.chevronDown, size: 20),
                      onTap: () => setState(() => _advanced = !_advanced),
                    ),
                  ],
                ),
                if (_advanced)
                  CupertinoFormSection.insetGrouped(
                    header: Text(l10n.connectAccessHeader),
                    footer: Text(l10n.connectAccessFooter),
                    children: [
                      CupertinoTextFormFieldRow(
                        key: const Key('connect-access-id'),
                        controller: _clientId,
                        prefix: Text(l10n.connectAccessClientId),
                        autocorrect: false,
                        enableSuggestions: false,
                        enabled: !_busy,
                      ),
                      CupertinoTextFormFieldRow(
                        key: const Key('connect-access-secret'),
                        controller: _clientSecret,
                        prefix: Text(l10n.connectAccessClientSecret),
                        obscureText: true,
                        autocorrect: false,
                        enableSuggestions: false,
                        enabled: !_busy,
                      ),
                      CupertinoListTile(
                        key: const Key('connect-access-help'),
                        title: Text(l10n.connectAccessHelp),
                        trailing: const CupertinoListTileChevron(),
                        onTap: () => openHelp(l10n, zh: accessHelpZh, en: accessHelpEn),
                      ),
                    ],
                  ),
                FormError(_error),
                PrimaryButton(
                  key: const Key('connect-next'),
                  label: l10n.connectNext,
                  busyLabel: _busy ? l10n.connectChecking : null,
                  onPressed: _next,
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
