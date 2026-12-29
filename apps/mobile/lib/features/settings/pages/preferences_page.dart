// 设置 · 偏好（D54，和网页的「设置 · 偏好」对齐）：排序、时间、编辑（底部留白）、外部图片和媒体、外观（跟随手机配色、启动图标）。
// 排序、时间、底部留白、外部图片和媒体是服务器上的偏好，所有设备共用，这里能改（要联网，2026-12-01 定的）；默认笔记类型、界面语言在 Web 里改。
// 外观存在这台手机上（settings.json）。
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:riverpod_annotation/riverpod_annotation.dart';

import '../../../core/platform/app_icon.dart';
import '../../../core/theme/theme_providers.dart';
import '../../../core/ui/dialogs.dart';
import '../../../core/ui/grouped_list.dart';
import '../../../core/ui/text_join.dart';
import '../../../core/ui/ui_kit.dart';
import '../../../domain/instances/instances_controller.dart';
import '../../../domain/library/library_actions.dart';
import '../../../domain/library/library_providers.dart';
import '../../../domain/library/space.dart';
import '../../../l10n/app_localizations.dart';
import '../../library/library_widgets.dart' show describeLibraryFailure;
import '../end_space_section.dart';
import '../external_media_section.dart';
import '../time_display_section.dart';
import 'settings_subpage.dart';

part 'preferences_page.g.dart';

/// 桌面上现在用的启动图标。部件测试里没有平台那一侧，当作默认的笔尖
@riverpod
Future<AppIcon> currentAppIcon(Ref ref) async {
  try {
    return await AppIconSwitcher.current();
  } catch (_) {
    return AppIcon.nib;
  }
}

/// 启动图标的预览（按这台手机的图标形状裁好的 PNG）
@riverpod
Future<Uint8List?> appIconPreview(Ref ref, AppIcon icon) async {
  try {
    return await AppIconSwitcher.preview(icon, 144);
  } catch (_) {
    return null;
  }
}

/// 文件夹的几种排法（和 Web 的设置一样的顺序）
List<(String, String)> folderSorts(AppLocalizations l10n) => [
  ('manual', l10n.sortManual),
  ('name_asc', l10n.sortNameAsc),
  ('name_desc', l10n.sortNameDesc),
  ('created_desc', l10n.sortCreatedDesc),
  ('created_asc', l10n.sortCreatedAsc),
  ('updated_desc', l10n.sortModifiedDesc),
  ('updated_asc', l10n.sortModifiedAsc),
];

/// 笔记的几种排法
List<(String, String)> noteSorts(AppLocalizations l10n) => [
  ('updated_desc', l10n.sortEditedDesc),
  ('updated_asc', l10n.sortEditedAsc),
  ('created_desc', l10n.sortCreatedDesc),
  ('created_asc', l10n.sortCreatedAsc),
  ('title_asc', l10n.sortTitleAsc),
  ('title_desc', l10n.sortTitleDesc),
];

class PreferencesPage extends ConsumerWidget {
  const PreferencesPage({super.key});

  /// 选一种排法，改服务器上的偏好。连不上时提示
  void _pickSort(
    BuildContext context,
    WidgetRef ref, {
    required String title,
    required List<(String, String)> options,
    required String current,
    required bool folders,
  }) {
    final l10n = AppLocalizations.of(context);
    showActionSheet(
      context,
      title: title,
      actions: [
        for (final (value, label) in options)
          SheetAction(
            label,
            value == current ? LucideIcons.check : LucideIcons.arrowDownUp,
            () async {
              if (value == current) return;
              try {
                await ref
                    .read(libraryActionsProvider(Space.normal))
                    .updateSort(folderSort: folders ? value : null, noteSort: folders ? null : value);
              } on LibraryActionException catch (error) {
                Toast.post(describeLibraryFailure(l10n, error.reason));
              }
            },
            selected: value == current,
            key: Key('sort-$value'),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final record = ref.watch(instancesProvider.select((s) => s.current));
    final follow = ref.watch(followSystemAccentProvider);
    final icon = ref.watch(currentAppIconProvider).value ?? AppIcon.nib;
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final preferences = ref.watch(libraryPreferencesProvider);
    final canChange = record != null && !record.needsLogin;
    String labelOf(List<(String, String)> options, String value) =>
        options.firstWhere((option) => option.$1 == value, orElse: () => options.first).$2;

    Widget iconChoice(AppIcon choice, String label) {
      final preview = ref.watch(appIconPreviewProvider(choice)).value;
      final selected = icon == choice;
      return Expanded(
        child: Semantics(
          button: true,
          selected: selected,
          label: label,
          excludeSemantics: true,
          child: GestureDetector(
            key: Key('settings-icon-${choice.name}'),
            onTap: selected ? null : () => AppIconSwitcher.set(choice),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Column(
                children: [
                  Container(
                    padding: const EdgeInsets.all(3),
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(color: selected ? primary : const Color(0x00000000), width: 2),
                    ),
                    child: SizedBox.square(
                      dimension: 56,
                      child: preview == null
                          ? Icon(choice == AppIcon.nib ? LucideIcons.penTool : LucideIcons.stickyNote, size: 32)
                          : Image.memory(preview),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(label, style: TextStyle(color: selected ? primary : null)),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return SettingsSubpage(
      key: const Key('settings-preferences-page'),
      title: l10n.settingsPreferences,
      children: [
        CupertinoListSection.insetGrouped(
          header: SectionText.header(l10n.settingsSort),
          footer: SectionText.footer(l10n.settingsSortFooter),
          children: [
            CupertinoListTile(
              key: const Key('settings-folder-sort'),
              backgroundColor: background,
              leading: Icon(LucideIcons.folderTree, color: primary),
              title: Text(l10n.settingsFolderSort),
              additionalInfo: Text(labelOf(folderSorts(l10n), preferences.folderSort)),
              trailing: const CupertinoListTileChevron(),
              onTap: canChange
                  ? () => _pickSort(
                      context,
                      ref,
                      title: l10n.settingsFolderSort,
                      options: folderSorts(l10n),
                      current: preferences.folderSort,
                      folders: true,
                    )
                  : null,
            ),
            CupertinoListTile(
              key: const Key('settings-note-sort'),
              backgroundColor: background,
              leading: Icon(LucideIcons.arrowDownWideNarrow, color: primary),
              title: Text(l10n.settingsNoteSort),
              additionalInfo: Text(labelOf(noteSorts(l10n), preferences.noteSort)),
              trailing: const CupertinoListTileChevron(),
              onTap: canChange
                  ? () => _pickSort(
                      context,
                      ref,
                      title: l10n.settingsNoteSort,
                      options: noteSorts(l10n),
                      current: preferences.noteSort,
                      folders: false,
                    )
                  : null,
            ),
          ],
        ),
        TimeDisplaySection(canChange: canChange),
        EndSpaceSection(canChange: canChange),
        ExternalMediaSection(canChange: canChange),
        CupertinoListSection.insetGrouped(
          header: SectionText.header(l10n.settingsAppearance),
          footer: SectionText.footer(l10n.sentences([l10n.settingsFollowAccentFooter, l10n.settingsAppIconFooter])),
          children: [
            SwitchTile(
              switchKey: const Key('settings-follow-accent'),
              backgroundColor: background,
              leading: Icon(LucideIcons.palette, color: primary),
              title: Text(l10n.settingsFollowAccent),
              value: follow,
              onChanged: (value) => ref.read(followSystemAccentProvider.notifier).set(value),
            ),
            Container(
              color: background,
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(l10n.settingsAppIcon),
                  Row(
                    children: [
                      iconChoice(AppIcon.nib, l10n.settingsAppIconNib),
                      iconChoice(AppIcon.noteLock, l10n.settingsAppIconNoteLock),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
        SettingsNote(l10n.settingsPreferencesFooter),
      ],
    );
  }
}
