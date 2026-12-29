// 设置 · 分享（和移动 Web 的 features/shares/ui-mobile/SharesSection.vue 的上半部分一样）：这个实例上所有还有效的分享，
// 可以勾选、批量撤销，笔记的名字点了打开那篇笔记，到期、密码、次数写在下面。
// 分享的限额和熔断只在 Web 里改（要再次验证主密码），这里一句说明指过去（2026-12-01 定的，D37）。要联网。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:sn_api/sn_api.dart';
import 'package:sn_store/sn_store.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../domain/library/library_providers.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/shares/shares.dart';
import '../../domain/sync/sync_controller.dart';
import '../../l10n/app_localizations.dart';
import '../library/library_widgets.dart' show noteTitle;
import 'share_sheet.dart';

class SharesPage extends ConsumerStatefulWidget {
  const SharesPage({super.key});

  @override
  ConsumerState<SharesPage> createState() => _SharesPageState();
}

class _SharesPageState extends ConsumerState<SharesPage> {
  ShareList? _list;
  ShareFailure? _error;

  /// 「分享页每日请求预算」是 0：分享处于停用状态。读不到时为 false
  bool _disabled = false;
  bool _loading = false;
  bool _revoking = false;
  final _checked = <String>{};

  SharesApi get _api => ref.read(sharesApiProvider);

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    if (_loading) return;
    setState(() => _loading = true);
    try {
      final limits = _api.limits().then<Limits?>((value) => value, onError: (Object _) => null);
      final list = await _api.list();
      // 撤销了、到期了的，这台设备上记着的链接也不要了
      await (await ref.read(currentStoreProvider.future))?.keepShareLinks(list.items.map((share) => share.id));
      final disabled = (await limits)?.dailyShareRequests == 0;
      if (!mounted) return;
      setState(() {
        _list = list;
        _error = null;
        _disabled = disabled;
        // 不在列表里的不能还勾着
        _checked.retainAll(list.items.map((share) => share.id));
      });
    } catch (error) {
      if (mounted) setState(() => _error = shareFailureOf(error));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _revokeOne(String id) async {
    if (await revokeShareFlow(context, ref, id)) await _load();
  }

  /// 一个一个撤销：撤销是单条的接口，中途失败时前面的已经生效
  Future<void> _revokeChecked() async {
    final l10n = AppLocalizations.of(context);
    final ids = [..._checked];
    if (ids.isEmpty || _revoking) return;
    final confirmed = await showConfirm(
      context,
      title: l10n.sharesRevokeSelectedTitle,
      message: l10n.sharesRevokeSelectedMessage(ids.length),
      confirmText: l10n.shareRevoke,
      destructive: true,
      confirmKey: const Key('shares-revoke-confirm'),
    );
    if (!confirmed) return;
    setState(() => _revoking = true);
    var done = 0;
    try {
      final db = await ref.read(currentStoreProvider.future);
      for (final id in ids) {
        await _api.revoke(id);
        await db?.forgetShareLink(id);
        done += 1;
      }
      Toast.post(ids.length == 1 ? l10n.shareRevoked : l10n.sharesRevokedCount(done));
    } catch (error) {
      Toast.post(describeShareFailure(l10n, shareFailureOf(error)));
    } finally {
      if (mounted) setState(() => _revoking = false);
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final list = _list;
    final cell = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final tertiary = CupertinoColors.tertiaryLabel.resolveFrom(context);
    final red = CupertinoColors.systemRed.resolveFrom(context);
    final rows = list?.items ?? const <Share>[];
    final allChecked = rows.isNotEmpty && _checked.length == rows.length;

    return CupertinoPageScaffold(
      backgroundColor: CupertinoColors.systemGroupedBackground,
      child: CustomScrollView(
        key: const Key('shares-page'),
        physics: const AlwaysScrollableScrollPhysics(parent: BouncingScrollPhysics()),
        slivers: [
          CupertinoSliverNavigationBar(largeTitle: Text(l10n.settingsShares)),
          CupertinoSliverRefreshControl(onRefresh: _load),
          SliverSafeArea(
            top: false,
            sliver: SliverList.list(
              children: [
                if (_error case final error?)
                  NoticeBar(
                    describeShareFailure(l10n, error),
                    key: const Key('shares-error'),
                    icon: LucideIcons.cloudOff,
                    color: CupertinoColors.systemRed,
                    action: CupertinoButton(
                      key: const Key('shares-retry'),
                      padding: EdgeInsets.zero,
                      minimumSize: const Size(44, 24),
                      onPressed: _load,
                      child: Text(l10n.shareRetry, style: const TextStyle(fontSize: 14)),
                    ),
                  ),
                if (_disabled) NoticeBar(l10n.sharesDisabled, key: const Key('shares-disabled')),
                if (list == null && _error == null)
                  const Padding(padding: EdgeInsets.all(48), child: CupertinoActivityIndicator())
                else if (list != null) ...[
                  CupertinoListSection.insetGrouped(
                    key: const Key('shares-list'),
                    header: SectionText.header(l10n.sharesAll),
                    footer: rows.isEmpty ? null : SectionText.footer(l10n.sharesApprox),
                    children: [
                      CupertinoListTile(
                        backgroundColor: cell,
                        leading: rows.isEmpty
                            ? Icon(LucideIcons.share2, color: secondary)
                            : _Check(
                                key: const Key('shares-check-all'),
                                value: allChecked,
                                semanticLabel: l10n.sharesSelectAll,
                                onChanged: (on) => setState(() {
                                  _checked.clear();
                                  if (on ?? false) _checked.addAll(rows.map((share) => share.id));
                                }),
                              ),
                        title: Text(
                          l10n.sharesCount(list.active, list.maxActive),
                          key: const Key('shares-count'),
                          style: TextStyle(color: secondary, fontSize: 15),
                        ),
                      ),
                      if (rows.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                          child: Text(l10n.sharesEmpty, style: TextStyle(fontSize: 15, height: 1.4, color: secondary)),
                        ),
                      for (final share in rows)
                        CupertinoListTile(
                          key: Key('shares-row-${share.id}'),
                          backgroundColor: cell,
                          padding: const EdgeInsetsDirectional.fromSTEB(20, 10, 14, 10),
                          leading: _Check(
                            key: Key('shares-check-${share.id}'),
                            value: _checked.contains(share.id),
                            onChanged: (on) => setState(() {
                              if (on ?? false) {
                                _checked.add(share.id);
                              } else {
                                _checked.remove(share.id);
                              }
                            }),
                          ),
                          title: GestureDetector(
                            key: Key('shares-open-${share.id}'),
                            onTap: () => context.push('/notes/${share.noteId}'),
                            child: Text(
                              noteTitle(l10n, share.noteTitle),
                              style: TextStyle(color: CupertinoTheme.of(context).primaryColor),
                            ),
                          ),
                          subtitle: Text(
                            [
                              '${l10n.sharesRowExpires(ref.watch(timeFormatProvider).full(share.expiresAt))} · '
                                  '${share.hasPassword ? l10n.sharesRowPassword : l10n.sharesRowNoPassword}',
                              '${l10n.sharesRowViews(share.maxViews == null ? '${share.viewCount}' : '${share.viewCount} / ${share.maxViews}')}'
                                  ' · ${l10n.sharesRowRequests(share.requestsToday)}',
                            ].join('\n'),
                            maxLines: 3,
                            style: TextStyle(fontSize: 13, height: 1.4, color: share.exhausted ? tertiary : secondary),
                          ),
                          trailing: CupertinoButton(
                            key: Key('shares-revoke-${share.id}'),
                            padding: const EdgeInsets.only(left: 12),
                            minimumSize: const Size(44, 44),
                            onPressed: _revoking ? null : () => _revokeOne(share.id),
                            child: Text(l10n.shareRevoke, style: TextStyle(color: red)),
                          ),
                        ),
                    ],
                  ),
                  if (rows.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(20, 4, 20, 0),
                      child: CupertinoButton.tinted(
                        key: const Key('shares-revoke-selected'),
                        onPressed: _checked.isEmpty || _revoking ? null : _revokeChecked,
                        child: Text(
                          l10n.sharesRevokeSelected(_checked.length),
                          style: TextStyle(color: _checked.isEmpty ? null : red),
                        ),
                      ),
                    ),
                ],
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
                  child: Text(
                    l10n.sharesLimitsInWeb,
                    key: const Key('shares-limits-in-web'),
                    style: TextStyle(fontSize: 13, height: 1.4, color: secondary),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// 勾选框：没勾时是和行一样的底色加灰边（CupertinoCheckbox 默认的白底在深色下是一块白）
class _Check extends StatelessWidget {
  const _Check({super.key, required this.value, required this.onChanged, this.semanticLabel});

  final bool value;
  final ValueChanged<bool?> onChanged;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final primary = CupertinoTheme.of(context).primaryColor;
    final cell = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    return CupertinoCheckbox(
      value: value,
      onChanged: onChanged,
      semanticLabel: semanticLabel,
      fillColor: WidgetStateProperty.resolveWith((states) => states.contains(WidgetState.selected) ? primary : cell),
      checkColor: CupertinoColors.white,
      // 不是 WidgetStateBorderSide 时只在没勾的时候画
      side: BorderSide(color: CupertinoColors.systemGrey.resolveFrom(context), width: 1.2),
    );
  }
}
