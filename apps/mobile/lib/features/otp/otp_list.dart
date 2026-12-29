// 验证码器解锁后的列表（M13 阶段 7，docs/15-mobile-client.md 第 6.9 节）：置顶的在最前，然后是没分组的、各个分组。
// 每行：图标（本机的图标包里找，找不到是首字母色块，otp_icon.dart）、发行方和账号名、当前验证码、倒计时；设置里打开了才显示下一个验证码。
// 验证码默认不直接显示（设置里可以打开），藏着时不算码。点一下那一行：复制（标成敏感、30 秒后清空剪贴板），藏着的
// 同时显示出来、30 秒后藏回去（2026-12-11 定的）。左滑置顶、编辑、删除（进「最近删除」，先确认）。
// 名字只在那一行画出来时解开；搜索时才解开全部账号的名字来比，搜完（清空搜索框、离开）就丢掉。
import 'dart:async';
import 'dart:math' as math;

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
import '../../domain/otp/otp_time.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart';
import 'otp_clock_banner.dart';
import 'otp_icon.dart';
import 'otp_notices.dart';
import 'otp_page.dart' show otpProblemText;

/// 发行方是 Cloudflare 时提醒另外保存备用恢复码（docs/20-otp-authenticator-plan.md 第 8 节）
bool isCloudflare(String issuer) => issuer.toLowerCase().contains('cloudflare');

/// 验证码分成两半显示（6 位：123 456）；复制的是不带空格的
String spacedCode(String code) {
  final half = code.length ~/ 2;
  return '${code.substring(0, half)} ${code.substring(half)}';
}

/// 一行的标题：发行方，没有时用账号名，都没有时「未命名」
String otpTitle(AppLocalizations l10n, OtpItemDetails details) => details.issuer.isNotEmpty
    ? details.issuer
    : details.accountName.isNotEmpty
    ? details.accountName
    : l10n.otpNoIssuer;

/// 复制验证码，提示 30 秒后清空。系统自己弹剪贴板预览时（Android 13 起）提示条放在预览上面
Future<void> copyOtpCode(WidgetRef ref, AppLocalizations l10n, String code) async {
  try {
    final systemPreview = await ref.read(otpPlatformProvider).copyCode(code);
    Toast.post(l10n.otpCodeCopied, aboveClipboard: systemPreview);
  } catch (_) {
    Toast.post(l10n.otpErrorGeneric);
  }
}

/// 点一下：藏着的先显示出来（30 秒后藏回去），再复制当前的验证码。还在和服务器对时就先说一声，不复制
Future<void> revealAndCopy(WidgetRef ref, AppLocalizations l10n, String id, int period) async {
  if (ref.read(otpClockOffsetProvider).source == OtpTimeSource.pending) {
    Toast.post(l10n.otpTimeSyncing);
    return;
  }
  if (!ref.read(otpCodeShownProvider(id))) ref.read(otpRevealedProvider.notifier).reveal(id);
  final code = ref.read(otpCodeProvider(id, ref.read(otpClockProvider) ~/ period));
  if (code != null) await copyOtpCode(ref, l10n, code);
}

/// 删除一个账号前确认（进「最近删除」，[days] 天内能恢复，但删掉的是一道登录保护，2026-12-11 定的要确认）
Future<bool> confirmOtpDelete(BuildContext context, int days) async {
  final l10n = AppLocalizations.of(context);
  final ok = await showCupertinoDialog<bool>(
    context: context,
    builder: (dialog) => AppDialog(
      title: Text(l10n.otpDeleteTitle),
      content: Text(l10n.otpDeleteMessage(days)),
      actions: [
        AppDialogAction(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancel)),
        AppDialogAction(
          key: const Key('otp-delete-confirm'),
          isDestructiveAction: true,
          onPressed: () => Navigator.pop(dialog, true),
          child: Text(l10n.otpDelete),
        ),
      ],
    ),
  );
  return ok == true;
}

/// 解锁之后的内容：搜索框和列表
class OtpListView extends ConsumerStatefulWidget {
  const OtpListView({super.key});

  @override
  ConsumerState<OtpListView> createState() => _OtpListViewState();
}

class _OtpListViewState extends ConsumerState<OtpListView> {
  final _query = TextEditingController();

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  /// 搜索时解开全部账号的名字比一遍，比完不留
  Set<String> _matches(OtpListing listing, String query) {
    final otpId = ref.read(otpSessionProvider).otpId;
    if (otpId == null) return const {};
    final ward = ref.read(otpWardProvider);
    final needle = query.toLowerCase();
    final found = <String>{};
    for (final entry in [...listing.pinned, for (final list in listing.accounts.values) ...list]) {
      try {
        final d = ward.details(otpId, entry.id, entry.version, entry.envelope);
        if ('${d.issuer}\n${d.accountName}\n${d.note}'.toLowerCase().contains(needle)) found.add(entry.id);
      } on OtpWardException {
        continue;
      }
    }
    return found;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final listing = ref.watch(otpListingProvider);
    final query = _query.text.trim();
    final matches = query.isEmpty ? null : _matches(listing, query);
    bool shown(OtpEntry e) => matches == null || matches.contains(e.id);

    final sections = <(String?, List<OtpEntry>)>[
      (l10n.otpPinned, listing.pinned.where(shown).toList()),
      (listing.groups.isEmpty ? null : l10n.otpUngrouped, (listing.accounts[''] ?? const []).where(shown).toList()),
      for (final group in listing.groups) (group.id, (listing.accounts[group.id] ?? const []).where(shown).toList()),
    ];
    final groupIds = {for (final g in listing.groups) g.id};
    final children = <Widget>[];
    for (final (header, entries) in sections) {
      if (entries.isEmpty) continue;
      final title = header == null
          ? null
          : groupIds.contains(header)
          ? _GroupHeader(id: header)
          : SectionText.header(header);
      children.add(
        CupertinoListSection.insetGrouped(
          header: title,
          margin: const EdgeInsets.fromLTRB(formInset, 0, formInset, 10),
          hasLeading: true,
          children: [for (final e in entries) OtpAccountRow(key: ValueKey('otp-row-${e.id}'), entry: e)],
        ),
      );
    }

    return Column(
      key: const Key('otp-home'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const OtpClockBanner(),
        const OtpNoticeBanners(),
        if (ref.watch(otpSessionProvider.select((s) => s.problem)) case final problem?) ...[
          FormGap.top,
          FormAlert(otpProblemText(l10n, problem), color: CupertinoColors.systemBlue),
        ],
        if (listing.unreadable > 0) ...[
          FormGap.top,
          FormAlert(l10n.otpUnreadable(listing.unreadable), color: CupertinoColors.systemOrange),
        ],
        if (listing.accountCount == 0)
          Column(
            children: [
              EmptyState(icon: LucideIcons.shieldCheck, text: l10n.otpEmpty),
              FormNote(l10n.otpEmptyHint),
            ],
          )
        else ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(formInset, 8, formInset, 8),
            child: CupertinoSearchTextField(
              key: const Key('otp-search'),
              controller: _query,
              placeholder: l10n.otpSearch,
              autocorrect: false,
              enableIMEPersonalizedLearning: false,
              onChanged: (_) => setState(() {}),
            ),
          ),
          if (children.isEmpty) EmptyState(icon: LucideIcons.search, text: l10n.otpSearchEmpty) else ...children,
        ],
      ],
    );
  }
}

class _GroupHeader extends ConsumerWidget {
  const _GroupHeader({required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final name = ref.watch(otpDetailsProvider(id).select((d) => d?.groupName)) ?? '';
    return SectionText.header(name);
  }
}

class OtpCountdown extends StatelessWidget {
  const OtpCountdown({super.key, required this.remaining, required this.period, this.size = 18});

  final int remaining;
  final int period;
  final double size;

  @override
  Widget build(BuildContext context) {
    final urgent = remaining <= 5;
    final color = CupertinoDynamicColor.resolve(
      urgent ? CupertinoColors.systemRed : CupertinoTheme.of(context).primaryColor,
      context,
    );
    return CustomPaint(
      size: Size.square(size),
      painter: _RingPainter(
        fraction: remaining / period,
        color: color,
        track: CupertinoColors.systemFill.resolveFrom(context),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  _RingPainter({required this.fraction, required this.color, required this.track});

  final double fraction;
  final Color color;
  final Color track;

  @override
  void paint(Canvas canvas, Size size) {
    final stroke = size.width / 6;
    final rect = Offset(stroke / 2, stroke / 2) & Size(size.width - stroke, size.height - stroke);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(rect, 0, math.pi * 2, false, paint..color = track);
    canvas.drawArc(rect, -math.pi / 2, math.pi * 2 * fraction, false, paint..color = color);
  }

  @override
  bool shouldRepaint(_RingPainter old) => old.fraction != fraction || old.color != color || old.track != track;
}

/// 列表里的一个账号
class OtpAccountRow extends ConsumerWidget {
  const OtpAccountRow({super.key, required this.entry});

  final OtpEntry entry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final details = ref.watch(otpDetailsProvider(entry.id));
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    if (details == null) {
      // 更新的格式：只读，不算码
      return CupertinoListTile(
        leading: const OtpItemIcon(details: null),
        title: Text(l10n.otpReadOnly, maxLines: 2, style: TextStyle(fontSize: 14, color: secondary)),
      );
    }
    final period = details.settings?.period ?? 30;
    final digits = details.settings?.digits ?? 6;
    final shown = ref.watch(otpCodeShownProvider(entry.id));
    // 藏着时不看时间、不算码
    final now = shown ? ref.watch(otpClockProvider) : 0;
    final counter = now ~/ period;
    final code = shown ? ref.watch(otpCodeProvider(entry.id, counter)) : null;
    final next = shown && ref.watch(otpDisplayProvider.select((d) => d.showNext))
        ? ref.watch(otpCodeProvider(entry.id, counter + 1))
        : null;
    final remaining = period - now % period;
    final title = otpTitle(l10n, details);
    final primary = CupertinoTheme.of(context).primaryColor;
    final tertiary = CupertinoColors.tertiaryLabel.resolveFrom(context);

    final row = PressableRow(
      onTap: () => revealAndCopy(ref, l10n, entry.id, period),
      onLongPress: () => context.push('/otp/item/${entry.id}'),
      child: Semantics(
        button: true,
        hint: shown ? l10n.otpCopyHint : l10n.otpRevealHint,
        child: Padding(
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
                    if (details.accountName.isNotEmpty && details.accountName != title) ...[
                      const SizedBox(height: 2),
                      Text(
                        details.accountName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13, color: secondary),
                      ),
                    ],
                    // 换恢复密钥时选了「全部标成建议重新绑定」（阶段 8）：到网站换好、扫进新的之后删掉这一个
                    if (details.needsRebind) ...[
                      const SizedBox(height: 2),
                      Row(
                        key: Key('otp-rebind-${entry.id}'),
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(LucideIcons.link2, size: 13, color: CupertinoColors.systemOrange.resolveFrom(context)),
                          const SizedBox(width: 4),
                          Flexible(
                            child: Text(
                              l10n.otpRebindBadge,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 12, color: CupertinoColors.systemOrange.resolveFrom(context)),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (!shown)
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      spacedCode('•' * digits),
                      key: Key('otp-code-hidden-${entry.id}'),
                      style: TextStyle(fontSize: 24, fontWeight: FontWeight.w600, color: tertiary, letterSpacing: 1),
                    ),
                    Text(l10n.otpTapToReveal, style: TextStyle(fontSize: 12, color: tertiary)),
                  ],
                )
              else
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          code != null
                              ? spacedCode(code)
                              : ref.watch(otpClockOffsetProvider.select((t) => t.source == OtpTimeSource.pending))
                              ? l10n.otpTimeSyncingShort
                              : '',
                          key: Key('otp-code-${entry.id}'),
                          style: TextStyle(
                            fontSize: 24,
                            fontWeight: FontWeight.w600,
                            color: primary,
                            fontFeatures: const [FontFeature.tabularFigures()],
                            letterSpacing: 0.5,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Semantics(
                          label: l10n.otpSecondsLeft(remaining),
                          child: OtpCountdown(remaining: remaining, period: period),
                        ),
                      ],
                    ),
                    if (next != null)
                      Padding(
                        padding: const EdgeInsets.only(right: 26),
                        child: Text(
                          l10n.otpNextCode(spacedCode(next)),
                          key: Key('otp-next-${entry.id}'),
                          style: TextStyle(
                            fontSize: 12,
                            color: tertiary,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                      ),
                  ],
                ),
            ],
          ),
        ),
      ),
    );

    final editor = ref.read(otpEditorProvider);
    return SwipeRow(
      groupTag: 'otp',
      actions: [
        SwipeAction(
          entry.order.pinned ? l10n.otpUnpin : l10n.otpPin,
          entry.order.pinned ? LucideIcons.pinOff : LucideIcons.pin,
          CupertinoColors.systemOrange,
          () => unawaited(_guard(l10n, () => editor.update(entry.id, OtpEdit(pinned: !entry.order.pinned)))),
        ),
        SwipeAction(
          l10n.otpEdit,
          LucideIcons.pencil,
          CupertinoColors.systemIndigo,
          () => context.push('/otp/item/${entry.id}'),
        ),
        SwipeAction(l10n.otpDelete, LucideIcons.trash2, CupertinoColors.systemRed, () async {
          final days = ref.read(otpListingProvider).retentionDays;
          if (!await confirmOtpDelete(context, days)) return;
          if (await _guard(l10n, () => editor.delete(entry.id))) Toast.post(l10n.otpDeletedToast(days));
        }),
      ],
      child: row,
    );
  }

  static Future<bool> _guard(AppLocalizations l10n, Future<void> Function() action) async {
    try {
      await action();
      return true;
    } catch (_) {
      Toast.post(l10n.otpErrorGeneric);
      return false;
    }
  }
}
