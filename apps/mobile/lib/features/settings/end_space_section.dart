// 设置里的「编辑」：编辑区底部留白（2026-12-12 定的，D46；App 2026-12-15 跟上，和 Web 设置 · 偏好里的一样）。
// 写到最后时，最后一行可以往上滚，不必贴着底边；默认开、留可见高度的 50%，10% 到 90% 按 10% 调，关掉时滚到最后一行就停。
// 存在服务端偏好里（editor_end_space_enabled、editor_end_space），所有设备共用，改的时候要连上服务器（同 D47 的时间显示）。
// 数值用底部的选择表选（App 的设置都这样选，没有步进器；选一次只发一次请求）。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../data/instances/instance_store.dart';
import '../../domain/library/library_actions.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../l10n/app_localizations.dart';
import '../library/library_widgets.dart' show describeLibraryFailure;

class EndSpaceSection extends ConsumerWidget {
  const EndSpaceSection({super.key, required this.canChange});

  /// 连着实例、不用重新登录时才能改
  final bool canChange;

  /// 能选的数值：10% 到 90%，按 10%
  static List<int> get choices => [for (var value = endSpaceMin; value <= endSpaceMax; value += endSpaceStep) value];

  Future<void> _update(BuildContext context, WidgetRef ref, {bool? enabled, int? percent}) async {
    final l10n = AppLocalizations.of(context);
    try {
      await ref.read(libraryActionsProvider(Space.normal)).updateEndSpace(enabled: enabled, percent: percent);
    } on LibraryActionException catch (error) {
      Toast.post(describeLibraryFailure(l10n, error.reason));
    }
  }

  void _pick(BuildContext context, WidgetRef ref, int current) {
    final l10n = AppLocalizations.of(context);
    showActionSheet(
      context,
      title: l10n.settingsEndSpacePercent,
      actions: [
        for (final value in choices)
          SheetAction(
            '$value%',
            value == current ? LucideIcons.check : LucideIcons.percent,
            () async {
              if (value == current) return;
              await _update(context, ref, percent: value);
            },
            selected: value == current,
            key: Key('end-space-$value'),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final enabled = ref.watch(libraryPreferencesProvider.select((p) => p.endSpaceEnabled));
    final percent = ref.watch(libraryPreferencesProvider.select((p) => p.endSpace));
    return CupertinoListSection.insetGrouped(
      header: SectionText.header(l10n.settingsEditor),
      footer: SectionText.footer(l10n.settingsEndSpaceFooter),
      children: [
        SwitchTile(
          switchKey: const Key('settings-end-space'),
          backgroundColor: background,
          leading: Icon(LucideIcons.arrowDownToLine, color: primary),
          title: Text(l10n.settingsEndSpace),
          value: enabled,
          onChanged: canChange ? (value) => _update(context, ref, enabled: value) : null,
        ),
        if (enabled)
          CupertinoListTile(
            key: const Key('settings-end-space-percent'),
            backgroundColor: background,
            leading: Icon(LucideIcons.percent, color: primary),
            title: Text(l10n.settingsEndSpacePercent),
            additionalInfo: Text('$percent%'),
            trailing: const CupertinoListTileChevron(),
            onTap: canChange ? () => _pick(context, ref, percent) : null,
          ),
      ],
    );
  }
}
