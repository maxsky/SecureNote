// 设置里的「外部图片和媒体」（和网页的偏好一样，文案同一句）：普通笔记、私密笔记本各一项，各自的说明跟在下面。
// 「安全加载」（proxy，D50）由实例代取图片，只有普通笔记有，而且要实例支持（能力位 external_image_proxy，同步时记在本地库里）。
// 存在服务端偏好里（external_media_normal、external_media_vault），所有设备共用，改的时候要连上服务器。
// 私密笔记本那一项和网页一样，按实例支不支持私密笔记本显示、不看创建了没有；App 能连的实例（minServerVersion 起）都支持，所以总在。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/editor/editor_providers.dart' show syncStateRowProvider;
import '../../domain/library/library_actions.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../l10n/app_localizations.dart';
import '../library/library_widgets.dart' show describeLibraryFailure;

class ExternalMediaSection extends ConsumerWidget {
  const ExternalMediaSection({super.key, required this.canChange});

  /// 连着实例、不用重新登录时才能改
  final bool canChange;

  /// 能选的几种，顺序和网页一样。[proxy]：带上「安全加载」
  static List<(String, String)> options(AppLocalizations l10n, {required bool proxy}) => [
    ('click', l10n.settingsExternalMediaClick),
    if (proxy) ('proxy', l10n.settingsExternalMediaProxy),
    ('always', l10n.settingsExternalMediaAlways),
    ('never', l10n.settingsExternalMediaNever),
  ];

  static IconData _icon(String value) => switch (value) {
    'proxy' => LucideIcons.shieldCheck,
    'always' => LucideIcons.image,
    'never' => LucideIcons.imageOff,
    _ => LucideIcons.pointer,
  };

  void _pick(
    BuildContext context,
    WidgetRef ref, {
    required bool vault,
    required String current,
    required List<(String, String)> options,
  }) {
    final l10n = AppLocalizations.of(context);
    showActionSheet(
      context,
      title: vault ? l10n.settingsExternalMediaVaultTitle : l10n.settingsExternalMediaNormalTitle,
      actions: [
        for (final (value, label) in options)
          SheetAction(
            label,
            value == current ? LucideIcons.check : _icon(value),
            () async {
              if (value == current) return;
              try {
                await ref
                    .read(libraryActionsProvider(Space.normal))
                    .updateExternalMedia(normal: vault ? null : value, vault: vault ? value : null);
              } on LibraryActionException catch (error) {
                Toast.post(describeLibraryFailure(l10n, error.reason));
              }
            },
            selected: value == current,
            key: Key('external-media-$value'),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final normal = ref.watch(libraryPreferencesProvider.select((p) => p.externalMediaFor(vault: false)));
    final vault = ref.watch(libraryPreferencesProvider.select((p) => p.externalMediaFor(vault: true)));
    final capable = ref.watch(syncStateRowProvider.select((s) => s.value?.externalImageProxy == true));

    Widget tile({
      required String key,
      required IconData icon,
      required String title,
      required bool vault,
      required String current,
      required List<(String, String)> options,
    }) => CupertinoListTile(
      key: Key(key),
      backgroundColor: background,
      leading: Icon(icon, color: primary),
      title: Text(title),
      additionalInfo: Text(options.firstWhere((o) => o.$1 == current, orElse: () => options.first).$2),
      trailing: const CupertinoListTileChevron(),
      onTap: canChange ? () => _pick(context, ref, vault: vault, current: current, options: options) : null,
    );

    // 分成两组：下面那句说明只说自己这一项（安全加载不管私密笔记本）
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CupertinoListSection.insetGrouped(
          header: SectionText.header(l10n.settingsExternalMedia),
          footer: SectionText.footer(
            normal == 'proxy' ? l10n.settingsExternalMediaProxyFooter : l10n.settingsExternalMediaFooter,
          ),
          children: [
            tile(
              key: 'settings-external-media',
              icon: LucideIcons.image,
              title: l10n.settingsExternalMediaNormal,
              vault: false,
              current: normal,
              // 已经选着「安全加载」的一定列出来：刚登录、还没同步过时能力位还没读到
              options: options(l10n, proxy: capable || normal == 'proxy'),
            ),
          ],
        ),
        CupertinoListSection.insetGrouped(
          footer: SectionText.footer(l10n.settingsExternalMediaVaultFooter),
          children: [
            tile(
              key: 'settings-external-media-vault',
              icon: LucideIcons.lock,
              title: l10n.vaultName,
              vault: true,
              current: vault,
              options: options(l10n, proxy: false),
            ),
          ],
        ),
      ],
    );
  }
}
