// 编辑页的格式工具栏（docs/15-mobile-client.md 第 5.6 节）：原生的一条，贴在键盘上方，按钮通过桥的 exec 发给编辑器。
// 按钮、分组和顺序和移动 Web 的 EditorToolbar 一样（apps/web/app/features/notes/core/useEditorToolbar.ts）：
// 撤销、重做、标题级别 | 加粗、斜体、删除线、行内代码、高亮、文字颜色、清除格式 | 列表、有序、任务、引用 |
// 代码块、表格、分隔线、链接、图片 | 行内公式、公式块、图表。放不下时横向滑动。
// 文字颜色、清除格式只有富文本有；Markdown 的高亮是点一下加上或去掉 <mark>。实例启用了附件时（阶段 7）：图片按钮里
// 可以从相册选、拍照（移动 Web 是一行「上传本机图片」，系统再让选相册还是相机），后面多一个回形针「上传图片、视频或文件」，
// 打开系统的文件选择，可以多选。
// 直接执行命令的按钮不抢 WebView 的焦点，点了键盘不收起；要弹出选择的（标题级别、颜色、图片）先让编辑器失去焦点、
// 键盘收起来，弹出的面板才不会被键盘挡住（和移动 Web 一样）。选好之后命令会把焦点还给编辑器。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/editor_bundle.dart';
import '../../core/ui/color_grid.dart';
import '../../core/ui/dialogs.dart';
import '../../domain/library/space.dart';
import '../../l10n/app_localizations.dart';

typedef ExecCommand = void Function(String command, [Map<String, Object?>? args]);

/// 从哪里选要上传的文件：相册、拍照、系统的文件选择
enum UploadSource { photos, camera, files }

class _Tool {
  const _Tool(this.command, this.icon, this.label, {this.args, this.activeWhen, this.disableWhenUnavailable = false});

  final String command;
  final IconData icon;
  final String label;
  final Map<String, Object?>? args;
  final String? activeWhen;
  final bool disableWhenUnavailable;

  /// 测试标识：命令名换成短横线的写法（tool-bold、tool-inline-math……），和 Web 一样
  Key get key => Key('tool-${command.replaceAllMapped(RegExp('[A-Z]'), (m) => '-${m[0]!.toLowerCase()}')}');
}

class EditorToolbar extends StatelessWidget {
  const EditorToolbar({
    super.key,
    required this.format,
    required this.selection,
    required this.colors,
    required this.onExec,
    required this.onBlur,
    this.attachments = false,
    this.onUpload,
    this.onOutline,
    this.onReading,
    this.formatting = true,
  });

  /// `rich` 或 `markdown`
  final String format;

  /// 编辑器报告的选区状态（SelectionState）。还没有时为 null：按钮先都能点，由编辑器决定执行不执行
  final Map<String, Object?>? selection;
  final EditorColors colors;
  final ExecCommand onExec;

  /// 让编辑器失去焦点（收起键盘），弹出选择之前调用
  final Future<void> Function() onBlur;

  /// 实例启用了附件：可以上传
  final bool attachments;

  /// 选文件上传（选择器由调用的地方打开）
  final void Function(UploadSource source)? onUpload;

  /// 打开目录、进全屏阅读（D49）：固定在右端，不跟着格式按钮滑走
  final VoidCallback? onOutline;
  final VoidCallback? onReading;

  /// 有没有格式按钮。Markdown 预览、私密笔记断网只读时没有，只剩右端的目录和全屏阅读
  final bool formatting;

  bool get _rich => format == 'rich';

  bool _active(String name) {
    final state = selection;
    if (state == null) return false;
    final marks = state['marks'] as Map<String, Object?>? ?? const {};
    final blocks = state['blocks'] as Map<String, Object?>? ?? const {};
    return (marks[name] ?? blocks[name]) == true;
  }

  bool _can(String command) => (selection?['can'] as Map<String, Object?>?)?[command] as bool? ?? true;

  int get _headingLevel => selection?['headingLevel'] as int? ?? 0;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final dark = CupertinoTheme.brightnessOf(context) == Brightness.dark;
    final primary = CupertinoTheme.of(context).primaryColor;
    final label = CupertinoColors.label.resolveFrom(context);
    final disabled = CupertinoColors.tertiaryLabel.resolveFrom(context);

    final groups = <List<_Tool>>[
      [
        _Tool('undo', LucideIcons.undo2, l10n.toolUndo, disableWhenUnavailable: true),
        _Tool('redo', LucideIcons.redo2, l10n.toolRedo, disableWhenUnavailable: true),
      ],
      [
        _Tool('bold', LucideIcons.bold, l10n.toolBold, activeWhen: 'bold'),
        _Tool('italic', LucideIcons.italic, l10n.toolItalic, activeWhen: 'italic'),
        _Tool('strike', LucideIcons.strikethrough, l10n.toolStrike, activeWhen: 'strike'),
        _Tool('code', LucideIcons.code, l10n.toolCode, activeWhen: 'code'),
      ],
      [
        _Tool('bulletList', LucideIcons.list, l10n.toolBulletList, activeWhen: 'bulletList'),
        _Tool('orderedList', LucideIcons.listOrdered, l10n.toolOrderedList, activeWhen: 'orderedList'),
        _Tool('taskList', LucideIcons.listChecks, l10n.toolTaskList, activeWhen: 'taskList'),
        _Tool('blockquote', LucideIcons.textQuote, l10n.toolBlockquote, activeWhen: 'blockquote'),
      ],
      [
        _Tool('codeBlock', LucideIcons.squareCode, l10n.toolCodeBlock),
        _Tool('table', LucideIcons.table, l10n.toolTable, args: const {'rows': 3, 'cols': 3, 'withHeaderRow': true}),
        _Tool('horizontalRule', LucideIcons.minus, l10n.toolHorizontalRule),
        _Tool('link', LucideIcons.link, l10n.toolLink, activeWhen: 'link'),
      ],
      [
        _Tool('inlineMath', LucideIcons.sigma, l10n.toolInlineMath),
        _Tool('blockMath', LucideIcons.squareSigma, l10n.toolBlockMath),
        _Tool('diagram', LucideIcons.workflow, l10n.toolDiagram),
      ],
    ];

    Widget iconButton({
      required Key key,
      required IconData icon,
      required String tooltip,
      required VoidCallback? onPressed,
      bool active = false,
      Color? tint,
    }) => Semantics(
      button: true,
      selected: active,
      label: tooltip,
      excludeSemantics: true,
      child: CupertinoButton(
        key: key,
        padding: EdgeInsets.zero,
        minimumSize: const Size(40, 40),
        onPressed: onPressed,
        child: Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(
            color: active ? primary.withValues(alpha: 0.14) : null,
            borderRadius: BorderRadius.circular(8),
          ),
          child: Icon(icon, size: 19, color: onPressed == null ? disabled : (tint ?? (active ? primary : label))),
        ),
      ),
    );

    Widget tool(_Tool item) => iconButton(
      key: item.key,
      icon: item.icon,
      tooltip: item.label,
      active: item.activeWhen != null && _active(item.activeWhen!),
      onPressed: item.disableWhenUnavailable && !_can(item.command) ? null : () => onExec(item.command, item.args),
    );

    Future<void> pickHeading() async {
      await onBlur();
      if (!context.mounted) return;
      final options = [0, 1, 2, 3, 4];
      await showActionSheet(
        context,
        title: l10n.toolHeadingLevel,
        actions: [
          for (final level in options)
            SheetAction(
              level == 0 ? l10n.toolParagraph : l10n.toolHeading(level),
              const [
                LucideIcons.pilcrow,
                LucideIcons.heading1,
                LucideIcons.heading2,
                LucideIcons.heading3,
                LucideIcons.heading4,
              ][level],
              () => level == 0 ? onExec('paragraph') : onExec('heading', {'level': level}),
              selected: level == _headingLevel,
              key: Key('heading-$level'),
            ),
        ],
      );
    }

    Future<void> pickColor({required bool highlight}) async {
      final presets = highlight ? colors.highlight : colors.text;
      final kind = highlight ? 'highlight' : 'text';
      final current = selection?[highlight ? 'highlightColor' : 'textColor'] as String?;
      final names = highlight ? l10n.toolHighlightColorNames : l10n.toolColorNames;
      await onBlur();
      if (!context.mounted) return;
      final picked = await showColorSheet(
        context,
        title: highlight ? l10n.toolHighlight : l10n.toolTextColor,
        presets: presets,
        swatch: (name) => colors.swatch(name, kind: kind, dark: dark),
        label: (name) => _colorName(names, name),
        current: current,
        customLabel: l10n.toolCustomColor,
        noneLabel: highlight ? l10n.toolHighlightNone : l10n.toolTextColorDefault,
        cancelLabel: l10n.cancel,
        keyPrefix: highlight ? 'highlight' : 'text-color',
      );
      if (picked == null) return;
      onExec(highlight ? 'highlight' : 'textColor', {'color': picked.value});
    }

    Future<void> insertImageUrl() async {
      final src = await showNameDialog(
        context,
        title: l10n.toolImageTitle,
        placeholder: 'https://…',
        confirmText: l10n.ok,
        keyboardType: TextInputType.url,
        validate: (_) => null,
        private: SpaceScope.of(context) == Space.vault,
      );
      if (src != null && src.trim().isNotEmpty) onExec('image', {'src': src.trim()});
    }

    final upload = attachments && onUpload != null && _can('upload');

    Future<void> insertImage() async {
      await onBlur();
      if (!context.mounted) return;
      if (!upload) return insertImageUrl();
      // 能上传时先选来源：相册、拍照，或者填外部图片的地址
      String? choice;
      await showActionSheet(
        context,
        title: l10n.toolImageSheetTitle,
        actions: [
          SheetAction(
            l10n.toolImagePhotos,
            LucideIcons.images,
            () => choice = 'photos',
            key: const Key('image-photos'),
          ),
          SheetAction(
            l10n.toolImageCamera,
            LucideIcons.camera,
            () => choice = 'camera',
            key: const Key('image-camera'),
          ),
          SheetAction(l10n.toolImageUrl, LucideIcons.link, () => choice = 'url', key: const Key('image-url')),
        ],
      );
      if (!context.mounted) return;
      switch (choice) {
        case 'photos':
          onUpload!(UploadSource.photos);
        case 'camera':
          onUpload!(UploadSource.camera);
        case 'url':
          await insertImageUrl();
      }
    }

    // 标题级别跟在撤销、重做后面
    final heading = Semantics(
      button: true,
      label: l10n.toolHeadingLevel,
      child: CupertinoButton(
        key: const Key('tool-heading'),
        padding: const EdgeInsets.symmetric(horizontal: 8),
        minimumSize: const Size(40, 40),
        onPressed: pickHeading,
        child: Text(
          _headingLevel > 0 ? l10n.toolHeading(_headingLevel) : l10n.toolParagraph,
          style: TextStyle(fontSize: 15, color: _headingLevel > 0 ? primary : label),
        ),
      ),
    );
    final textColor = colors.swatch(selection?['textColor'] as String?, kind: 'text', dark: dark);
    final highlightColor = colors.swatch(selection?['highlightColor'] as String?, kind: 'text', dark: dark);

    final children = <Widget>[];
    for (var index = 0; index < groups.length; index++) {
      children.addAll(groups[index].map(tool));
      if (index == 0) children.add(heading);
      if (index == 1) {
        children.add(
          iconButton(
            key: const Key('tool-highlight'),
            icon: LucideIcons.highlighter,
            tooltip: l10n.toolHighlight,
            active: _active('highlight'),
            tint: _rich ? highlightColor : null,
            onPressed: _rich ? () => pickColor(highlight: true) : () => onExec('highlight'),
          ),
        );
        if (_rich) {
          children.addAll([
            iconButton(
              key: const Key('tool-text-color'),
              icon: LucideIcons.baseline,
              tooltip: l10n.toolTextColor,
              active: textColor != null,
              tint: textColor,
              onPressed: _can('textColor') ? () => pickColor(highlight: false) : null,
            ),
            iconButton(
              key: const Key('tool-clear-format'),
              icon: LucideIcons.removeFormatting,
              tooltip: l10n.toolClearFormat,
              onPressed: _can('clearFormat') ? () => onExec('clearFormat') : null,
            ),
          ]);
        }
      }
      if (index == 3) {
        children.add(
          iconButton(
            key: const Key('tool-image'),
            icon: LucideIcons.image,
            tooltip: l10n.toolImage,
            onPressed: insertImage,
          ),
        );
        if (attachments) {
          children.add(
            iconButton(
              key: const Key('tool-upload'),
              icon: LucideIcons.paperclip,
              tooltip: l10n.toolUpload,
              onPressed: upload
                  ? () async {
                      await onBlur();
                      onUpload!(UploadSource.files);
                    }
                  : null,
            ),
          );
        }
      }
      if (index < groups.length - 1) {
        children.add(
          Container(
            width: 0.5,
            height: 22,
            margin: const EdgeInsets.symmetric(horizontal: 4),
            color: CupertinoColors.separator.resolveFrom(context),
          ),
        );
      }
    }

    // 没有键盘时避开屏幕底部的手势条；键盘弹出时贴着键盘。用 padding（手势条减去键盘，键盘弹出时是 0），
    // 不看 viewInsets：编辑页的 CupertinoPageScaffold 给键盘让出位置后，把子树里的 viewInsets 清成了 0，
    // 这里永远以为没有键盘，键盘上面会多出手势条那么高的一条空白（2026-12-22 在模拟器上看到的）
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Semantics(
      container: true,
      explicitChildNodes: true,
      label: l10n.toolbarLabel,
      child: Container(
        key: const Key('editor-toolbar'),
        padding: EdgeInsets.only(bottom: bottom),
        decoration: BoxDecoration(
          color: CupertinoColors.secondarySystemBackground.resolveFrom(context),
          border: Border(top: BorderSide(color: CupertinoColors.separator.resolveFrom(context), width: 0.5)),
        ),
        child: SizedBox(
          height: 48,
          child: Row(
            children: [
              Expanded(
                child: formatting
                    ? ListView(
                        scrollDirection: Axis.horizontal,
                        padding: const EdgeInsets.symmetric(horizontal: 6),
                        children: [for (final child in children) Center(child: child)],
                      )
                    : const SizedBox.shrink(),
              ),
              if (formatting && (onOutline != null || onReading != null))
                Container(width: 0.5, height: 22, color: CupertinoColors.separator.resolveFrom(context)),
              if (onOutline != null)
                iconButton(
                  key: const Key('note-outline'),
                  icon: LucideIcons.tableOfContents,
                  tooltip: l10n.outlineTitle,
                  onPressed: () async {
                    await onBlur();
                    onOutline!();
                  },
                ),
              if (onReading != null)
                iconButton(
                  key: const Key('note-reading'),
                  icon: LucideIcons.maximize,
                  tooltip: l10n.readingOpen,
                  onPressed: onReading,
                ),
            ],
          ),
        ),
      ),
    );
  }

  static String _colorName(String names, String key) {
    // names 是「red:红,orange:橙,…」
    for (final pair in names.split(',')) {
      final parts = pair.split(':');
      if (parts.length == 2 && parts[0] == key) return parts[1];
    }
    return key;
  }
}
