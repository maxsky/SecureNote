// 验证码器列表的「调整顺序」（M13 阶段 7 第 5 步）：「更多」里打开，导航栏右边的「完成」退出。每一处（置顶、未分组、
// 各个分组）各自拖动，按住右边的把手；要换分组在账号的编辑页里改。这时不算码、不显示验证码，点、左滑都不起作用。
// 拖完马上存（排序键，06 第 9.5 节的标签 6），和别的改动一样推送。分组之间的顺序在分组管理页里调。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/ui/reorderable_group.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/otp/otp_items.dart';
import '../../l10n/app_localizations.dart';
import '../vault/vault_texts.dart' show FormNote;
import 'otp_icon.dart';
import 'otp_list.dart';

class OtpReorderView extends ConsumerWidget {
  const OtpReorderView({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final listing = ref.watch(otpListingProvider);
    final sections = <(Widget, List<OtpEntry>)>[
      (SectionHeader(l10n.otpPinned), listing.pinned),
      (SectionHeader(listing.groups.isEmpty ? l10n.otpAccounts : l10n.otpUngrouped), listing.accounts[''] ?? const []),
      for (final group in listing.groups) (_GroupTitle(id: group.id), listing.accounts[group.id] ?? const []),
    ];
    return CustomScrollView(
      key: const Key('otp-reorder'),
      slivers: [
        SliverToBoxAdapter(child: FormNote(l10n.otpReorderHint)),
        for (final (header, entries) in sections)
          if (entries.isNotEmpty)
            SliverReorderableGroup(
              header: header,
              itemCount: entries.length,
              dividerIndent: 70,
              itemKey: (i) => ValueKey('otp-reorder-${entries[i].id}'),
              itemBuilder: (context, i) => OtpNameRow(entry: entries[i]),
              onReorder: (from, to) async {
                try {
                  await ref.read(otpEditorProvider).reorder(entries, from, to);
                } catch (_) {
                  Toast.post(l10n.otpErrorGeneric);
                }
              },
            ),
        const SliverToBoxAdapter(child: SizedBox(height: 24)),
      ],
    );
  }
}

/// 一处的标题（样子和 SectionText.header 一样，放在分组外面）
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsetsDirectional.fromSTEB(36, 16, 20, 6),
    child: Semantics(
      header: true,
      child: Text(text, style: TextStyle(fontSize: 13, color: CupertinoColors.secondaryLabel.resolveFrom(context))),
    ),
  );
}

class _GroupTitle extends ConsumerWidget {
  const _GroupTitle({required this.id});

  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      SectionHeader(ref.watch(otpDetailsProvider(id).select((d) => d?.groupName)) ?? '');
}

/// 只有名字的一行：首字母色块、发行方和账号名，不算码
class OtpNameRow extends ConsumerWidget {
  const OtpNameRow({super.key, required this.entry});

  final OtpEntry entry;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final details = ref.watch(otpDetailsProvider(entry.id));
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final title = details == null ? l10n.otpReadOnly : otpTitle(l10n, details);
    final account = details?.accountName ?? '';
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 0, 10),
      child: Row(
        children: [
          OtpItemIcon(details: details, size: 36),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16)),
                if (account.isNotEmpty && account != title)
                  Text(
                    account,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 13, color: secondary),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
