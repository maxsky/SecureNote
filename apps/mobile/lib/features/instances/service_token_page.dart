// 改登记过的实例的 Cloudflare Access 服务令牌（docs/15-mobile-client.md 第 3.1 节）：实例列表里左滑进来。
// 样子照连接页的「高级」。存着的 Client Secret 不显示，只说明已设置；保存、清除之前先探测一次（service_token.dart）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/app_info.dart';
import '../../core/ui/dialogs.dart';
import '../../core/ui/help_link.dart';
import '../../core/ui/ui_kit.dart';
import '../../data/instances/instance_store.dart';
import '../../domain/instances/connect_service.dart';
import '../../domain/instances/instances_controller.dart';
import '../../domain/instances/service_token.dart';
import '../../l10n/app_localizations.dart';
import '../connect/connect_texts.dart';
import '../vault/vault_texts.dart' show FormLink;

class ServiceTokenPage extends ConsumerStatefulWidget {
  const ServiceTokenPage({super.key, required this.instanceId});

  final String instanceId;

  @override
  ConsumerState<ServiceTokenPage> createState() => _ServiceTokenPageState();
}

class _ServiceTokenPageState extends ConsumerState<ServiceTokenPage> {
  final _clientId = TextEditingController();
  final _clientSecret = TextEditingController();

  /// 存着的 Client ID，没设置过时为 null。Client Secret 不拿到页面上
  String? _savedId;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _clientId.dispose();
    _clientSecret.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final String? id;
    try {
      id = (await ref.read(instanceSecretsProvider).load(widget.instanceId)).access?.clientId;
    } catch (error) {
      // 手机正好锁上了，机密解不开：照样能填新的
      debugPrint('SecureNote: cannot read the service token: ${error.runtimeType}');
      return;
    }
    if (mounted) setState(() => _savedId = id);
  }

  Future<void> _save() async {
    final clientId = _clientId.text.trim();
    final clientSecret = _clientSecret.text.trim();
    if (clientId.isEmpty || clientSecret.isEmpty) {
      setState(() => _error = AppLocalizations.of(context).connectAccessIncomplete);
      return;
    }
    await _apply(AccessToken(clientId, clientSecret));
  }

  Future<void> _clear() async {
    final l10n = AppLocalizations.of(context);
    final agreed = await showConfirm(
      context,
      title: l10n.serviceTokenClearTitle,
      confirmText: l10n.serviceTokenClear,
      destructive: true,
      confirmKey: const Key('service-token-clear-confirm'),
    );
    if (agreed && mounted) await _apply(null);
  }

  Future<void> _apply(AccessToken? access) async {
    if (_busy) return;
    final l10n = AppLocalizations.of(context);
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final failure = await ref.read(serviceTokenUpdaterProvider)(widget.instanceId, access);
      if (failure == null) {
        Toast.post(access == null ? l10n.serviceTokenCleared : l10n.saveClean);
        if (mounted) context.pop();
        return;
      }
      if (!mounted) return;
      setState(
        // 不带令牌被挡住，只会是在清除：通用的说法是去连接页的「高级」里填，这里不合适
        () => _error = failure == ProbeFailure.accessRequired
            ? l10n.serviceTokenStillRequired
            : describeProbeFailure(l10n, failure),
      );
    } catch (error) {
      debugPrint('SecureNote: cannot save the service token: ${error.runtimeType}');
      if (mounted) setState(() => _error = l10n.serviceTokenFailed);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final saved = _savedId;
    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(middle: Text(l10n.instancesServiceToken)),
      child: SafeArea(
        child: ListView(
          key: const Key('service-token-page'),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          children: [
            CupertinoFormSection.insetGrouped(
              header: Text(l10n.connectAccessHeader),
              footer: Text(l10n.connectAccessFooter),
              children: [
                CupertinoTextFormFieldRow(
                  key: const Key('service-token-id'),
                  controller: _clientId,
                  prefix: Text(l10n.connectAccessClientId),
                  placeholder: saved,
                  autocorrect: false,
                  enableSuggestions: false,
                  textInputAction: TextInputAction.next,
                  enabled: !_busy,
                ),
                CupertinoTextFormFieldRow(
                  key: const Key('service-token-secret'),
                  controller: _clientSecret,
                  prefix: Text(l10n.connectAccessClientSecret),
                  placeholder: saved == null ? null : l10n.serviceTokenSet,
                  obscureText: true,
                  autocorrect: false,
                  enableSuggestions: false,
                  textInputAction: TextInputAction.done,
                  enabled: !_busy,
                  onFieldSubmitted: (_) => _save(),
                ),
                CupertinoListTile(
                  key: const Key('service-token-help'),
                  title: Text(l10n.connectAccessHelp),
                  trailing: const CupertinoListTileChevron(),
                  onTap: () => openHelp(l10n, zh: accessHelpZh, en: accessHelpEn),
                ),
              ],
            ),
            FormError(_error),
            PrimaryButton(
              key: const Key('service-token-save'),
              label: l10n.dialogSave,
              busyLabel: _busy ? l10n.connectChecking : null,
              onPressed: _save,
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
            ),
            if (saved != null)
              FormLink(
                key: const Key('service-token-clear'),
                label: l10n.serviceTokenClear,
                destructive: true,
                onPressed: _busy ? null : _clear,
              ),
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }
}
