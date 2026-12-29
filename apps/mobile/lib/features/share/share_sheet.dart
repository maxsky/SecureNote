// 笔记的分享面板（内容和移动 Web 的 features/shares/ui-mobile/ShareDialog.vue 一样，docs/12-sharing.md 第 8 节）：
// 从底部弹出，列出这篇笔记的分享、创建分享（有效期、访问密码、访问次数上限）、撤销。
// 和 Web 不一样的几处（2026-12-01 定的，D37）：
// - 这台设备上建的分享，完整链接记在本地库里（加密的；服务器只存令牌的哈希），以后打开还能复制、「发送给…」
//   （交给系统的分享面板）；Web 和别的设备上建的只有条目，没有完整链接；
// - 这篇已经有能用的链接时，先列出来让你直接用，表单收起，点「新建一个分享链接」才展开；没有时直接是表单；
// - 链接不会丢了，点空白处可以关。
// 要联网：连不上时说明原因、可以重试。笔记还没传到服务器时先不能创建，同步上去之后自动可以。
import 'dart:async';
import 'dart:math' as math;

import 'package:clock/clock.dart';
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/platform/sensitive_clipboard.dart';
import '../../core/platform/system_share.dart';
import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/time_format.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../domain/lock/app_lock.dart';
import '../../domain/shares/shares.dart';
import '../../domain/sync/sync_controller.dart';
import '../../l10n/app_localizations.dart';
import '../library/library_widgets.dart' show noteTitle;

/// 打开分享面板
Future<void> showShareSheet(BuildContext context, {required String noteId}) => showCupertinoModalPopup<void>(
  context: context,
  builder: (context) => ShareSheet(noteId: noteId),
);

/// 把小时数写成人话：整天的写成天，其余写成小时（和 Web 的 describeHours 一样）
String describeHours(AppLocalizations l10n, int hours) =>
    hours % 24 == 0 ? l10n.shareDays(hours ~/ 24) : l10n.shareHours(hours);

/// 分享的接口失败时界面上的说法
String describeShareFailure(AppLocalizations l10n, ShareFailure failure) => switch (failure.kind) {
  ShareFailureKind.offline => l10n.shareErrorOffline,
  ShareFailureKind.session => l10n.shareErrorSession,
  ShareFailureKind.tooMany => l10n.shareErrorTooMany(failure.max ?? 0),
  ShareFailureKind.disabled => l10n.shareErrorDisabled,
  ShareFailureKind.ttlTooLong => l10n.shareErrorTtlTooLong(describeHours(l10n, failure.max ?? 0)),
  ShareFailureKind.inTrash => l10n.shareErrorInTrash,
  ShareFailureKind.notOnServer => l10n.shareErrorNotOnServer,
  ShareFailureKind.other => l10n.shareErrorOther,
};

/// 列表里一条分享的说明：什么时候到期、访问了多少次（有没有密码用左边的锁表示，2026-12-01 定的）
String describeShare(AppLocalizations l10n, TimeFormat time, Share share) {
  final views = share.maxViews == null ? '${share.viewCount}' : '${share.viewCount} / ${share.maxViews}';
  return l10n.shareItemSummary(
    time.full(share.expiresAt),
    share.exhausted ? '$views${l10n.shareItemLimitReached}' : views,
  );
}

String _presetLabel(AppLocalizations l10n, TtlPreset preset) => switch (preset) {
  TtlPreset.hour => l10n.shareTtlHour,
  TtlPreset.day => l10n.shareTtlDay,
  TtlPreset.week => l10n.shareTtlWeek,
  TtlPreset.month => l10n.shareTtlMonth,
  TtlPreset.custom => l10n.shareTtlCustom,
};

/// 撤销一个分享：先确认，撤销后提示，这台设备上记着的链接也删掉。返回是否撤销了；失败时提示原因
Future<bool> revokeShareFlow(BuildContext context, WidgetRef ref, String id) async {
  final l10n = AppLocalizations.of(context);
  final confirmed = await showConfirm(
    context,
    title: l10n.shareRevokeTitle,
    message: l10n.shareRevokeMessage,
    confirmText: l10n.shareRevoke,
    destructive: true,
    confirmKey: const Key('share-revoke-confirm'),
  );
  if (!confirmed) return false;
  try {
    await ref.read(sharesApiProvider).revoke(id);
  } catch (error) {
    Toast.post(describeShareFailure(l10n, shareFailureOf(error)));
    return false;
  }
  await (await ref.read(currentStoreProvider.future))?.forgetShareLink(id);
  Toast.post(l10n.shareRevoked);
  return true;
}

class ShareSheet extends ConsumerStatefulWidget {
  const ShareSheet({super.key, required this.noteId});

  final String noteId;

  @override
  ConsumerState<ShareSheet> createState() => _ShareSheetState();
}

class _ShareSheetState extends ConsumerState<ShareSheet> {
  var _preset = const ShareForm().preset;
  var _unit = const ShareForm().customUnit;
  final _customValue = TextEditingController(text: '${const ShareForm().customValue}');
  final _password = TextEditingController();
  final _maxViews = TextEditingController();
  final _scroll = ScrollController();

  bool _loading = true;
  ShareFailure? _loadError;

  /// 设置里的「分享最长有效期」。读不到时为 null，由服务端把关
  int? _maxTtlHours;

  /// 这篇笔记还有效的分享（服务器上的），和这台设备上记着的链接（分享 id → 链接）
  List<Share> _shares = const [];
  Map<String, String> _links = const {};

  /// 表单展开着：没有能用的链接时一打开就展开，有的话点「新建一个分享链接」才展开
  bool _formOpen = false;
  bool _creating = false;
  String? _formError;

  /// 刚创建的那个，标一下
  String? _justCreated;

  SharesApi get _api => ref.read(sharesApiProvider);

  /// 能直接用的链接：这台设备上记着、访问次数没到上限
  bool get _hasUsable => _shares.any((share) => _links.containsKey(share.id) && !share.exhausted);

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  @override
  void dispose() {
    _customValue.dispose();
    _password.dispose();
    _maxViews.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<int?> _readMaxTtl() async {
    try {
      return (await _api.limits()).shareMaxTtlHours;
    } catch (_) {
      return null;
    }
  }

  /// 服务器上的分享，和这台设备上记着的链接（服务器上已经没有的不再记着）
  Future<({List<Share> shares, Map<String, String> links})> _fetch() async {
    final list = await _api.list(noteId: widget.noteId);
    final db = await ref.read(currentStoreProvider.future);
    if (db == null) return (shares: list.items, links: const <String, String>{});
    await db.keepShareLinks(list.items.map((share) => share.id), noteId: widget.noteId);
    final links = await db.knownShareLinks(noteId: widget.noteId, now: clock.now().millisecondsSinceEpoch);
    // 这台设备上建的排在前面，新的在前；其余照服务器的顺序（快到期的在前）
    final mine = [
      for (final share in list.items)
        if (links.containsKey(share.id)) share,
    ]..sort((a, b) => b.createdAt.compareTo(a.createdAt));
    return (
      shares: [
        ...mine,
        for (final share in list.items)
          if (!links.containsKey(share.id)) share,
      ],
      links: links,
    );
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final maxTtl = _readMaxTtl();
      final (:shares, :links) = await _fetch();
      final max = await maxTtl;
      if (!mounted) return;
      setState(() {
        _shares = shares;
        _links = links;
        _maxTtlHours = max;
        _formOpen = !_hasUsable;
        // 默认的 7 天超过了最长有效期：换成能选的最长一项
        final available = availablePresets(max);
        if (!available.contains(_preset)) {
          _preset = available.length > 1 ? available[available.length - 2] : TtlPreset.custom;
        }
      });
    } catch (error) {
      if (mounted) setState(() => _loadError = shareFailureOf(error));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _refreshList() async {
    try {
      final (:shares, :links) = await _fetch();
      if (mounted) {
        setState(() {
          _shares = shares;
          _links = links;
        });
      }
    } catch (_) {}
  }

  Future<void> _create() async {
    if (_creating) return;
    FocusScope.of(context).unfocus();
    final l10n = AppLocalizations.of(context);
    final form = ShareForm(
      preset: _preset,
      customValue: int.tryParse(_customValue.text),
      customUnit: _unit,
      password: _password.text,
      maxViews: int.tryParse(_maxViews.text),
    );
    final (:request, :error) = toShareRequest(form, _maxTtlHours);
    if (error != null) {
      setState(
        () => _formError = switch (error) {
          ShareFormError.ttlRequired => l10n.shareErrorTtlRequired,
          ShareFormError.ttlTooLong => l10n.shareErrorTtlTooLong(describeHours(l10n, _maxTtlHours ?? 0)),
          ShareFormError.passwordTooShort => l10n.shareErrorPasswordTooShort,
        },
      );
      return;
    }
    setState(() {
      _formError = null;
      _creating = true;
    });
    try {
      final created = await _api.create(widget.noteId, request!);
      final share = created.share;
      // 完整链接只在这一次出现：记进本地库
      await (await ref.read(currentStoreProvider.future))?.rememberShareLink(
        id: share.id,
        noteId: widget.noteId,
        url: created.url,
        expiresAt: share.expiresAt,
        createdAt: share.createdAt,
      );
      _password.clear();
      _maxViews.clear();
      _justCreated = share.id;
      _formOpen = false;
      Toast.post(share.hasPassword ? l10n.shareCreatedPasswordHint : l10n.shareCreatedTitle);
      await _refreshList();
      if (_scroll.hasClients) {
        unawaited(_scroll.animateTo(0, duration: const Duration(milliseconds: 250), curve: Curves.easeOut));
      }
    } catch (error) {
      _formError = describeShareFailure(l10n, shareFailureOf(error));
    } finally {
      if (mounted) setState(() => _creating = false);
    }
  }

  Future<void> _copy(String url) async {
    final l10n = AppLocalizations.of(context);
    // 标成敏感：Android 13 起复制后的预览里不显示链接。那时系统自己提示「已复制」，App 不再提示
    if (!await copySensitive(url)) Toast.post(l10n.shareCopied);
  }

  Future<void> _send(String url) async {
    final l10n = AppLocalizations.of(context);
    try {
      // 系统的分享面板开着时离开 App 不算（应用锁）
      await ref.read(appLockProvider.notifier).whileAway(() => ref.read(systemShareProvider)(url));
    } catch (_) {
      Toast.post(l10n.shareErrorOther);
    }
  }

  Future<void> _revoke(String id) async {
    if (!await revokeShareFlow(context, ref, id) || !mounted) return;
    await _refreshList();
    // 能用的链接都撤销了：直接给表单
    if (mounted && !_hasUsable) setState(() => _formOpen = true);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final media = MediaQuery.of(context);
    final row = ref.watch(noteRowProvider(Space.normal, widget.noteId)).value;
    final notOnServer = row != null && row.server == null;
    final keyboard = media.viewInsets.bottom;
    final height = math.min(media.size.height * 0.9, media.size.height - keyboard - media.viewPadding.top - 8);

    return Padding(
      padding: EdgeInsets.only(bottom: keyboard),
      child: Container(
        key: const Key('share-sheet'),
        height: height,
        decoration: BoxDecoration(
          color: CupertinoColors.systemGroupedBackground.resolveFrom(context),
          borderRadius: const BorderRadius.vertical(top: Radius.circular(12)),
        ),
        child: Column(
          children: [
            // 面板在屏幕下面：导航栏不用再让出状态栏的高度
            MediaQuery.removePadding(
              context: context,
              removeTop: true,
              child: CupertinoNavigationBar(
                automaticallyImplyLeading: false,
                backgroundColor: const Color(0x00000000),
                border: null,
                middle: Text(
                  l10n.shareTitle(noteTitle(l10n, row?.title ?? '')),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                trailing: CupertinoButton(
                  key: const Key('share-close'),
                  padding: EdgeInsets.zero,
                  minimumSize: const Size(44, 44),
                  onPressed: () => Navigator.of(context).pop(),
                  child: Icon(LucideIcons.x, semanticLabel: l10n.shareClose),
                ),
              ),
            ),
            Expanded(
              child: _loading
                  ? const Center(child: CupertinoActivityIndicator())
                  // 内容不多，一次建完（ListView 按需建，滚到下面的按钮时位置估不准）
                  : SingleChildScrollView(
                      controller: _scroll,
                      padding: EdgeInsets.only(bottom: media.viewPadding.bottom + 24),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: _loadError != null
                            ? [_intro(context, l10n), _loadFailed(l10n, _loadError!)]
                            : [
                                _intro(context, l10n),
                                if (notOnServer)
                                  NoticeBar(
                                    l10n.shareErrorNotOnServer,
                                    key: const Key('share-not-synced'),
                                    icon: LucideIcons.cloudUpload,
                                  ),
                                if (_shares.isNotEmpty) _existing(context, l10n),
                                if (_formOpen)
                                  ..._form(context, l10n, notOnServer: notOnServer)
                                else
                                  Padding(
                                    padding: const EdgeInsets.fromLTRB(20, 8, 20, 0),
                                    child: CupertinoButton.tinted(
                                      key: const Key('share-new'),
                                      onPressed: () => setState(() => _formOpen = true),
                                      child: _iconLabel(LucideIcons.plus, l10n.shareNew),
                                    ),
                                  ),
                              ],
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _intro(BuildContext context, AppLocalizations l10n) => Padding(
    padding: const EdgeInsets.fromLTRB(20, 4, 20, 4),
    child: Text(
      l10n.shareIntro,
      style: TextStyle(fontSize: 13, height: 1.4, color: CupertinoColors.secondaryLabel.resolveFrom(context)),
    ),
  );

  Widget _loadFailed(AppLocalizations l10n, ShareFailure failure) => Padding(
    padding: const EdgeInsets.only(top: 8),
    child: NoticeBar(
      describeShareFailure(l10n, failure),
      key: const Key('share-load-error'),
      icon: LucideIcons.cloudOff,
      color: CupertinoColors.systemRed,
      action: failure.kind == ShareFailureKind.session
          ? null
          : CupertinoButton(
              key: const Key('share-retry'),
              padding: EdgeInsets.zero,
              minimumSize: const Size(44, 24),
              onPressed: _load,
              child: Text(l10n.shareRetry, style: const TextStyle(fontSize: 14)),
            ),
    ),
  );

  Widget _iconLabel(IconData icon, String label) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(icon, size: 18),
      const SizedBox(width: 6),
      Flexible(child: Text(label, overflow: TextOverflow.ellipsis)),
    ],
  );

  /// 这篇笔记的分享：这台设备上建的有完整链接，可以复制、发送；别处建的只说明一句。每条都能撤销
  Widget _existing(BuildContext context, AppLocalizations l10n) {
    final cell = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final tertiary = CupertinoColors.tertiaryLabel.resolveFrom(context);
    final red = CupertinoColors.systemRed.resolveFrom(context);
    return CupertinoListSection.insetGrouped(
      key: const Key('share-list'),
      header: SectionText.header(_hasUsable ? l10n.shareExistingPrompt : l10n.shareExisting),
      footer: _links.isEmpty ? null : SectionText.footer(l10n.shareLinksLocal),
      children: [
        for (final share in _shares)
          Container(
            key: Key('share-item-${share.id}'),
            color: cell,
            padding: const EdgeInsets.fromLTRB(16, 10, 6, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Text.rich(
                          TextSpan(
                            children: [
                              // 有访问密码是锁上的锁，没有是打开的锁
                              WidgetSpan(
                                alignment: PlaceholderAlignment.middle,
                                child: Padding(
                                  padding: const EdgeInsets.only(right: 6),
                                  child: Icon(
                                    share.hasPassword ? LucideIcons.lock : LucideIcons.lockOpen,
                                    key: Key('share-lock-${share.id}-${share.hasPassword ? 'on' : 'off'}'),
                                    size: 16,
                                    color: share.exhausted ? tertiary : secondary,
                                    semanticLabel: share.hasPassword
                                        ? l10n.shareItemPassword
                                        : l10n.shareItemNoPassword,
                                  ),
                                ),
                              ),
                              if (share.id == _justCreated)
                                WidgetSpan(
                                  alignment: PlaceholderAlignment.middle,
                                  child: Padding(
                                    padding: const EdgeInsets.only(right: 6),
                                    child: Tag(l10n.shareJustCreated, color: CupertinoColors.systemGreen),
                                  ),
                                ),
                              TextSpan(text: describeShare(l10n, ref.watch(timeFormatProvider), share)),
                            ],
                          ),
                          style: TextStyle(fontSize: 14, height: 1.4, color: share.exhausted ? tertiary : secondary),
                        ),
                      ),
                    ),
                    CupertinoButton(
                      key: Key('share-revoke-${share.id}'),
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      minimumSize: const Size(44, 32),
                      onPressed: () => _revoke(share.id),
                      child: Text(l10n.shareRevoke, style: TextStyle(color: red, fontSize: 15)),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                if (_links[share.id] case final url?) ...[
                  Padding(
                    padding: const EdgeInsets.only(right: 10),
                    child: Text(
                      url,
                      key: Key('share-link-${share.id}'),
                      style: TextStyle(fontSize: 15, height: 1.4, color: share.exhausted ? tertiary : null),
                    ),
                  ),
                  const SizedBox(height: 10),
                  Padding(
                    padding: const EdgeInsets.only(right: 10),
                    child: Row(
                      children: [
                        Expanded(
                          child: CupertinoButton.tinted(
                            key: Key('share-copy-${share.id}'),
                            sizeStyle: CupertinoButtonSize.medium,
                            onPressed: () => _copy(url),
                            child: _iconLabel(LucideIcons.copy, l10n.shareCopy),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: CupertinoButton.filled(
                            key: Key('share-send-${share.id}'),
                            sizeStyle: CupertinoButtonSize.medium,
                            onPressed: () => _send(url),
                            child: _iconLabel(LucideIcons.share, l10n.shareSend),
                          ),
                        ),
                      ],
                    ),
                  ),
                ] else
                  Padding(
                    padding: const EdgeInsets.only(right: 10),
                    child: Text(
                      l10n.shareLinkElsewhere,
                      key: Key('share-elsewhere-${share.id}'),
                      style: TextStyle(fontSize: 13, height: 1.4, color: tertiary),
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }

  List<Widget> _form(BuildContext context, AppLocalizations l10n, {required bool notOnServer}) {
    final cell = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final max = _maxTtlHours;
    return [
      CupertinoListSection.insetGrouped(
        key: const Key('share-form'),
        header: SectionText.header(l10n.shareTtl),
        footer: max == null ? null : SectionText.footer(l10n.shareTtlMax(describeHours(l10n, max))),
        children: [
          Container(
            color: cell,
            padding: const EdgeInsets.all(10),
            child: CupertinoSlidingSegmentedControl<TtlPreset>(
              key: const Key('share-ttl'),
              groupValue: _preset,
              onValueChanged: (value) {
                if (value != null && !_creating) setState(() => _preset = value);
              },
              children: {
                for (final preset in availablePresets(max))
                  preset: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Text(
                      _presetLabel(l10n, preset),
                      key: Key('share-ttl-${preset.name}'),
                      maxLines: 1,
                      softWrap: false,
                      overflow: TextOverflow.fade,
                    ),
                  ),
              },
            ),
          ),
          if (_preset == TtlPreset.custom)
            Container(
              color: cell,
              padding: const EdgeInsets.fromLTRB(16, 6, 10, 6),
              child: Row(
                children: [
                  Text(l10n.shareTtlValue),
                  const SizedBox(width: 12),
                  Expanded(
                    child: CupertinoTextField.borderless(
                      key: const Key('share-ttl-value'),
                      controller: _customValue,
                      enabled: !_creating,
                      keyboardType: TextInputType.number,
                      inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(5)],
                      textAlign: TextAlign.end,
                    ),
                  ),
                  const SizedBox(width: 8),
                  CupertinoSlidingSegmentedControl<TtlUnit>(
                    key: const Key('share-ttl-unit'),
                    groupValue: _unit,
                    onValueChanged: (value) {
                      if (value != null && !_creating) setState(() => _unit = value);
                    },
                    children: {
                      TtlUnit.hours: Text(l10n.shareUnitHours, key: const Key('share-ttl-unit-hours')),
                      TtlUnit.days: Text(l10n.shareUnitDays, key: const Key('share-ttl-unit-days')),
                    },
                  ),
                ],
              ),
            ),
        ],
      ),
      CupertinoFormSection.insetGrouped(
        header: SectionText.header(l10n.sharePassword),
        footer: SectionText.footer(l10n.sharePasswordHint),
        children: [
          CupertinoTextFormFieldRow(
            key: const Key('share-password'),
            controller: _password,
            enabled: !_creating,
            placeholder: l10n.sharePasswordPlaceholder,
            obscureText: true,
            autocorrect: false,
            enableSuggestions: false,
          ),
        ],
      ),
      CupertinoFormSection.insetGrouped(
        header: SectionText.header(l10n.shareMaxViews),
        footer: SectionText.footer(l10n.shareMaxViewsHint),
        children: [
          CupertinoTextFormFieldRow(
            key: const Key('share-max-views'),
            controller: _maxViews,
            enabled: !_creating,
            placeholder: l10n.shareMaxViewsPlaceholder,
            keyboardType: TextInputType.number,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(7)],
          ),
        ],
      ),
      if (_formError case final message?)
        Padding(
          padding: const EdgeInsets.only(top: 12),
          child: NoticeBar(
            message,
            key: const Key('share-form-error'),
            icon: LucideIcons.circleAlert,
            color: CupertinoColors.systemRed,
          ),
        ),
      PrimaryButton(
        key: const Key('share-create'),
        label: l10n.shareCreate,
        busyLabel: _creating ? l10n.shareCreate : null,
        onPressed: notOnServer ? null : _create,
        padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
      ),
    ];
  }
}
