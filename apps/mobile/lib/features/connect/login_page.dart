// 输入主密码登录（docs/15-mobile-client.md 第 3 节）。两种情况：
// - 添加实例：连接页刚读过 meta，带着结果过来；
// - 重新登录（会话失效了）：按登记的地址重新读一次 meta，核对 instance_id。
// 实例开着人机验证时，先在临时的 WebView 里过挑战（turnstile_page.dart），再做密钥派生、提交。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_api/sn_api.dart';

import '../../core/ui/ui_kit.dart';
import '../../data/instances/instance_store.dart';
import '../../domain/instances/connect_service.dart';
import '../../domain/instances/instances_controller.dart';
import '../../domain/library/library_providers.dart';
import '../../l10n/app_localizations.dart';
import 'connect_texts.dart';
import 'turnstile_page.dart';

/// 要登录的是哪个实例
class LoginTarget {
  LoginTarget.fresh(ProbeOk probe, this.access)
    : origin = probe.origin,
      instanceId = probe.instanceId,
      title = probe.meta.title,
      meta = probe.meta,
      deviceToken = null;

  LoginTarget.existing(InstanceRecord record, InstanceSecrets secrets)
    : origin = record.origin,
      instanceId = record.id,
      title = record.title,
      meta = null,
      access = secrets.access,
      deviceToken = secrets.deviceToken;

  final String origin;
  final String instanceId;
  final String title;

  /// 添加实例时连接页读到的 meta；重新登录时为 null，提交时现读
  final Meta? meta;
  final AccessToken? access;
  final String? deviceToken;
}

class LoginPage extends ConsumerStatefulWidget {
  /// 添加实例
  const LoginPage.fresh(LoginTarget this.target, {super.key}) : instanceId = null;

  /// 重新登录登记过的实例
  const LoginPage.existing(String this.instanceId, {super.key}) : target = null;

  final LoginTarget? target;
  final String? instanceId;

  @override
  ConsumerState<LoginPage> createState() => _LoginPageState();
}

class _LoginPageState extends ConsumerState<LoginPage> {
  final _password = TextEditingController();
  LoginTarget? _target;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _target = widget.target;
    final id = widget.instanceId;
    if (id != null) _loadExisting(id);
  }

  Future<void> _loadExisting(String id) async {
    final record = ref.read(instancesProvider).byId(id);
    if (record == null) {
      // 实例已经不在了（比如刚被移除）
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) context.go('/');
      });
      return;
    }
    final secrets = await ref.read(instanceSecretsProvider).load(id);
    if (mounted) setState(() => _target = LoginTarget.existing(record, secrets));
  }

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  void _showError(String text) => setState(() {
    _busy = false;
    _error = text;
  });

  Future<void> _submit() async {
    final target = _target;
    if (target == null || _busy) return;
    final l10n = AppLocalizations.of(context);
    final password = _password.text;
    if (password.isEmpty) return _showError(l10n.loginPasswordRequired);
    // 收起键盘：接下来可能弹出人机验证的页面，键盘不该挡在下面
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    final service = ref.read(connectServiceProvider);

    var origin = target.origin;
    var meta = target.meta;
    if (meta == null) {
      final probe = await service.probe(origin, access: target.access, expectedId: target.instanceId);
      if (!mounted) return;
      switch (probe) {
        case ProbeOk():
          origin = probe.origin;
          meta = probe.meta;
        case ProbeFailed(:final failure):
          return _showError(describeProbeFailure(l10n, failure));
      }
    }

    String? turnstileToken;
    final siteKey = meta.turnstileSiteKey;
    if (siteKey != null) {
      final result = await runTurnstile(context, origin: origin, siteKey: siteKey, behindAccess: target.access != null);
      if (!mounted) return;
      switch (result) {
        case TurnstilePassed(:final token):
          turnstileToken = token;
        case TurnstileNotNeeded():
          break;
        case TurnstileCancelled():
          return setState(() => _busy = false);
      }
    }

    final outcome = await service.login(
      origin: origin,
      expectedId: target.instanceId,
      password: password,
      deviceName: await ref.read(deviceNameProvider.future),
      access: target.access,
      deviceToken: target.deviceToken,
      turnstileToken: turnstileToken,
    );
    if (!mounted) return;
    switch (outcome) {
      case LoginOk():
        await ref.read(instancesProvider.notifier).saveLogin(outcome, access: target.access);
        if (mounted) context.go('/');
      case LoginFailed(:final failure, :final retryAfter):
        // 和 Web 一样：密码不对、被锁定时清空重新输；连不上、实例出错时留着（D44）
        if (failure == LoginFailure.wrongPassword || failure == LoginFailure.lockedOut) _password.clear();
        _showError(describeLoginFailure(l10n, failure, retryAfter));
    }
  }

  /// 会话自己失效、本地还有没推上去的改动时：说明登录后会推上去、什么时候之前不登录会被清掉（D46，同 Web 的登录页）。
  /// 只数当前实例的（首页的提示点进来的就是它）
  String? _keptNotice(AppLocalizations l10n) {
    final id = widget.instanceId;
    if (id == null) return null;
    final instances = ref.watch(instancesProvider);
    final since = instances.byId(id)?.lapsedAt;
    if (since == null || instances.currentId != id) return null;
    final pending = ref.watch(pendingCountProvider).value ?? 0;
    if (pending == 0) return null;
    return l10n.loginKeptPending(
      pending,
      ref.watch(timeFormatProvider).full(since.add(lapsedKeep).millisecondsSinceEpoch),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final target = _target;
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final kept = _keptNotice(l10n);
    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      child: CustomScrollView(
        slivers: [
          CupertinoSliverNavigationBar(largeTitle: Text(l10n.loginTitle)),
          if (target == null)
            const SliverFillRemaining(child: Center(child: CupertinoActivityIndicator()))
          else
            SliverSafeArea(
              top: false,
              sliver: SliverList.list(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
                    child: MergeSemantics(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(target.title, style: CupertinoTheme.of(context).textTheme.navTitleTextStyle),
                          const SizedBox(height: 2),
                          Text(target.origin, style: TextStyle(fontSize: 15, color: secondary)),
                        ],
                      ),
                    ),
                  ),
                  if (kept != null)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(10),
                        child: NoticeBar(kept, key: const Key('login-kept'), icon: LucideIcons.cloudUpload),
                      ),
                    ),
                  CupertinoFormSection.insetGrouped(
                    header: Text(l10n.loginPasswordLabel),
                    footer: Text(l10n.loginFooter),
                    children: [
                      CupertinoTextFormFieldRow(
                        key: const Key('login-password'),
                        controller: _password,
                        placeholder: l10n.loginPasswordPlaceholder,
                        obscureText: true,
                        autocorrect: false,
                        enableSuggestions: false,
                        autofillHints: const [AutofillHints.password],
                        textInputAction: TextInputAction.done,
                        enabled: !_busy,
                        autofocus: true,
                        onFieldSubmitted: (_) => _submit(),
                      ),
                    ],
                  ),
                  FormError(_error),
                  PrimaryButton(
                    key: const Key('login-submit'),
                    label: l10n.loginSubmit,
                    busyLabel: _busy ? l10n.loginSigningIn : null,
                    onPressed: _submit,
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
