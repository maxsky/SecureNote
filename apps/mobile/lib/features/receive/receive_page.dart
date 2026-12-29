// 保存到 SecureNote（M12 阶段 6，docs/15-mobile-client.md 第 5.10 节）：别的 App 里「分享 → SecureNote」之后打开这一页。
// 标题（网页的标题之类，可以改）、正文（分享来的文字，可以改、补充）、附件（可以去掉不要的；提前知道不合格的标红）、
// 存到哪里（实例有几个时可以换；私密笔记本解锁着时可以选它；文件夹）。
// 保存或取消之后回到分享来的那个 App（SecureNote 退到后面）；保存成功用系统的提示说一声（Flutter 画的提示条那时看不到了）。
// 开着应用锁时，这一页和别的页面一样先过锁（AppLockGate 盖在所有页面上面）。
// 选了私密笔记本时，页面上有私密笔记本的文件夹名，和私密页面一样有截屏保护（vault_screen.dart 的 PrivateContentShown）。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/share_platform.dart';
import '../../core/ui/app_dialog.dart';
import '../../core/ui/dialogs.dart';
import '../../core/ui/grouped_list.dart';
import '../../core/ui/size_format.dart';
import '../../core/ui/ui_kit.dart';
import '../../domain/attachments/attachments.dart';
import '../../domain/editor/editor_providers.dart';
import '../../domain/instances/instances_controller.dart';
import '../../domain/library/library_providers.dart';
import '../../domain/library/space.dart';
import '../../domain/receive/received_share.dart';
import '../../domain/vault/vault_screen.dart';
import '../../domain/vault/vault_session.dart';
import '../../l10n/app_localizations.dart';
import '../connect/connect_texts.dart';
import '../library/library_widgets.dart';

/// 不合格的原因怎么说
String shareSkipReason(AppLocalizations l10n, ShareSkip skip) => switch (skip.reason) {
  'too_large' => l10n.receiveReasonTooLarge(formatBytes(skip.maxBytes ?? 0)),
  'video_disabled' => l10n.uploadReasonVideo,
  'disabled' => l10n.uploadReasonDisabled,
  'empty' => l10n.receiveReasonEmpty,
  _ => l10n.receiveReasonUnreadable,
};

class ReceivePage extends ConsumerStatefulWidget {
  const ReceivePage({super.key});

  @override
  ConsumerState<ReceivePage> createState() => _ReceivePageState();
}

class _ReceivePageState extends ConsumerState<ReceivePage> {
  final _title = TextEditingController();
  final _body = TextEditingController();
  IncomingShare? _share;
  final _removed = <int>{};
  final _thumbs = <int, Uint8List>{};
  Space _space = Space.normal;
  String? _folderId;
  bool _busy = false;
  (int, int)? _progress;
  String? _error;

  /// 已经离开了（保存完、取消了）：不再处理这次分享
  bool _left = false;

  // dispose 里不能再经过 context 找 provider：先拿好（两个都一直留着）
  late final IncomingShares _shares;
  late final PrivateContentShown _private;

  @override
  void initState() {
    super.initState();
    _shares = ref.read(incomingSharesProvider.notifier);
    _private = ref.read(privateContentShownProvider.notifier);
    _load(ref.read(incomingSharesProvider));
  }

  @override
  void dispose() {
    // 不在这一页了（保存、取消，或者被别的导航带走）：这次分享不要了。截屏保护交还给路由
    // 拆界面的这一刻不能改 provider：放到这之后
    final share = _share;
    final shares = _shares;
    final private = _private;
    Future.microtask(() {
      if (share != null) shares.dismiss(share);
      private.set(false);
    });
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  void _load(IncomingShare? share) {
    if (share == null) return;
    final previous = _share;
    if (previous != null && previous.id != share.id) _shares.dismiss(previous);
    _share = share;
    _removed.clear();
    _thumbs.clear();
    _error = null;
    final subject = (share.subject ?? '').trim();
    _title.text = subject.runes.length > maxShareTitleChars
        ? String.fromCharCodes(subject.runes.take(maxShareTitleChars))
        : subject;
    _body.text = share.text ?? '';
    final platform = ref.read(sharePlatformProvider);
    for (final item in share.items) {
      final mime = item.mime ?? '';
      if (!mime.startsWith('image/') && !mime.startsWith('video/')) continue;
      unawaited(
        platform.thumbnail(share.id, item.index).then((bytes) {
          if (bytes != null && mounted && identical(_share, share)) setState(() => _thumbs[item.index] = bytes);
        }, onError: (Object _) {}),
      );
    }
  }

  List<SharedItem> get _items => [
    for (final item in _share?.items ?? const <SharedItem>[])
      if (!_removed.contains(item.index)) item,
  ];

  bool get _hasContent => _title.text.trim().isNotEmpty || _body.text.trim().isNotEmpty || _items.isNotEmpty;

  void _setSpace(Space space) {
    setState(() {
      _space = space;
      _folderId = null;
    });
    _private.set(space == Space.vault);
  }

  Future<void> _pickFolder() async {
    final l10n = AppLocalizations.of(context);
    final tree = ref.read(folderTreeProvider(_space)).value;
    if (tree == null) return;
    final picked = await showFolderPicker(
      context,
      title: l10n.receiveFolder,
      targets: tree.flatten(l10n.noteMoveRoot),
      current: _folderId,
    );
    if (picked != null && mounted) setState(() => _folderId = picked.id);
  }

  Future<void> _pickInstance() async {
    final l10n = AppLocalizations.of(context);
    final instances = ref.read(instancesProvider);
    await showActionSheet(
      context,
      title: l10n.instancesTitle,
      actions: [
        for (final record in instances.records)
          SheetAction(record.title, LucideIcons.server, () async {
            if (record.id == instances.currentId) return;
            _setSpace(Space.normal);
            await ref.read(instancesProvider.notifier).switchTo(record.id);
          }, selected: record.id == instances.currentId),
      ],
    );
  }

  /// 回到分享来的那个 App
  Future<void> _leave({String? toast}) async {
    if (_left) return;
    _left = true;
    final platform = ref.read(sharePlatformProvider);
    if (mounted) context.pop();
    if (toast != null) unawaited(platform.toast(toast).catchError((Object _) {}));
    await platform.toBack().catchError((Object _) {});
  }

  Future<void> _save() async {
    final share = _share;
    if (share == null || _busy || !_hasContent) return;
    final l10n = AppLocalizations.of(context);
    final items = _items;
    setState(() {
      _busy = true;
      _error = null;
      _progress = items.isEmpty ? null : (0, items.length);
    });
    try {
      final result = await ref
          .read(sharedNoteSaverProvider)
          .save(
            share,
            title: _title.text,
            text: _body.text,
            items: items,
            space: _space,
            folderId: _folderId,
            onProgress: (done, total) {
              if (mounted) setState(() => _progress = (done, total));
            },
          );
      if (!mounted) return;
      if (result.skipped.isNotEmpty) {
        await showCupertinoDialog<void>(
          context: context,
          builder: (context) => AppDialog(
            key: const Key('receive-skipped'),
            title: Text(l10n.receiveSkippedTitle(result.skipped.length)),
            content: Text(
              [for (final skip in result.skipped) l10n.receiveSkippedLine(skip.name, shareSkipReason(l10n, skip))]
                  .join('\n'),
            ),
            actions: [
              AppDialogAction(
                isDefaultAction: true,
                onPressed: () => Navigator.of(context).pop(),
                child: Text(l10n.ok),
              ),
            ],
          ),
        );
        if (!mounted) return;
      }
      await _leave(toast: l10n.receiveSaved);
    } on ShareSaveException catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _progress = null;
        _error = switch (error.failure) {
          ShareSaveFailure.noInstance => l10n.receiveNoInstance,
          ShareSaveFailure.vaultLocked => l10n.receiveVaultLocked,
          ShareSaveFailure.tooLong => l10n.receiveTooLong,
        };
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _progress = null;
        _error = l10n.receiveFailed;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    ref.listen(incomingSharesProvider, (_, next) {
      if (next != null && next.id != _share?.id && !_busy) setState(() => _load(next));
    });
    // 私密笔记本上了锁（或者换了实例）：换回普通区
    ref.listen(vaultUnlockedProvider, (_, unlocked) {
      if (!unlocked && _space == Space.vault) _setSpace(Space.normal);
    });
    final background = CupertinoColors.secondarySystemGroupedBackground.resolveFrom(context);
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final red = CupertinoColors.systemRed.resolveFrom(context);
    final primary = CupertinoTheme.of(context).primaryColor;
    final instances = ref.watch(instancesProvider);
    final unlocked = ref.watch(vaultUnlockedProvider);
    final limits = ref.watch(shareLimitsProvider).value;
    final tree = ref.watch(folderTreeProvider(_space)).value;
    final folderLabel = _folderId == null
        ? l10n.receiveFolderRoot
        : tree?.byId[_folderId]?.name ?? l10n.receiveFolderRoot;
    final share = _share;
    final items = share?.items ?? const <SharedItem>[];
    final kept = _items;
    final skips = {
      for (final item in kept)
        if (limits != null) item.index: precheckShared(item, limits),
    };
    final progress = _progress;
    // 编辑页用不了（系统 WebView 太旧）：正文由 Dart 版拼，只能存成 Markdown 笔记；这台手机上只能看源码，转义用的反斜杠
    // 会显示出来。只提示，不另外做显示（2026-12-06 定的）
    final markdownOnly = ref.watch(editorEngineProvider) is EditorUnavailable;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && !_busy) unawaited(_leave());
      },
      child: CupertinoPageScaffold(
        backgroundColor: CupertinoColors.systemGroupedBackground,
        child: CustomScrollView(
          slivers: [
            CupertinoSliverNavigationBar(
              largeTitle: Text(l10n.receiveTitle),
              automaticallyImplyLeading: false,
              leading: CupertinoButton(
                key: const Key('receive-cancel'),
                padding: EdgeInsets.zero,
                onPressed: _busy ? null : _leave,
                child: Text(l10n.cancel),
              ),
            ),
            SliverSafeArea(
              top: false,
              sliver: SliverList.list(
                children: [
                  CupertinoFormSection.insetGrouped(
                    header: SectionText.header(l10n.receiveTitleLabel),
                    children: [
                      CupertinoTextFormFieldRow(
                        key: const Key('receive-title'),
                        controller: _title,
                        placeholder: l10n.libraryUntitled,
                        enabled: !_busy,
                        textInputAction: TextInputAction.next,
                        inputFormatters: [_RuneLimit(maxShareTitleChars)],
                        onChanged: (_) => setState(() {}),
                      ),
                    ],
                  ),
                  CupertinoFormSection.insetGrouped(
                    header: SectionText.header(l10n.receiveBodyLabel),
                    footer: markdownOnly
                        ? SectionText.footer(l10n.receiveMarkdownOnly, key: const Key('receive-markdown-only'))
                        : null,
                    children: [
                      CupertinoTextFormFieldRow(
                        key: const Key('receive-body'),
                        controller: _body,
                        placeholder: l10n.receiveBodyPlaceholder,
                        enabled: !_busy,
                        minLines: 3,
                        maxLines: 8,
                        keyboardType: TextInputType.multiline,
                        onChanged: (_) => setState(() {}),
                      ),
                    ],
                  ),
                  if (items.isNotEmpty)
                    CupertinoListSection.insetGrouped(
                      header: SectionText.header(l10n.receiveAttachments(kept.length)),
                      footer: skips.values.any((skip) => skip != null)
                          ? SectionText.footer(l10n.receiveSkipFooter)
                          : null,
                      children: [
                        if (kept.isEmpty)
                          CupertinoListTile(backgroundColor: background, title: const Text('—'))
                        else
                          for (final item in kept)
                            _ItemTile(
                              key: Key('receive-item-${item.index}'),
                              item: item,
                              thumb: _thumbs[item.index],
                              skip: skips[item.index],
                              background: background,
                              secondary: secondary,
                              red: red,
                              primary: primary,
                              reason: skips[item.index] == null ? null : shareSkipReason(l10n, skips[item.index]!),
                              removeLabel: l10n.receiveRemove(item.name),
                              onRemove: _busy ? null : () => setState(() => _removed.add(item.index)),
                            ),
                      ],
                    ),
                  CupertinoListSection.insetGrouped(
                    header: SectionText.header(l10n.receiveTarget),
                    children: [
                      if (unlocked)
                        Container(
                          color: background,
                          padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
                          child: CupertinoSlidingSegmentedControl<Space>(
                            key: const Key('receive-space'),
                            groupValue: _space,
                            onValueChanged: (space) {
                              if (space != null && !_busy) _setSpace(space);
                            },
                            children: {
                              Space.normal: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 8),
                                child: Text(l10n.tabNotes),
                              ),
                              Space.vault: Padding(
                                padding: const EdgeInsets.symmetric(horizontal: 8),
                                child: Text(l10n.vaultName),
                              ),
                            },
                          ),
                        ),
                      if (instances.records.length > 1)
                        CupertinoListTile(
                          key: const Key('receive-instance'),
                          backgroundColor: background,
                          leading: Icon(LucideIcons.server, color: primary),
                          title: Text(l10n.instancesTitle),
                          additionalInfo: Text(instances.current?.title ?? ''),
                          trailing: const CupertinoListTileChevron(),
                          onTap: _busy ? null : _pickInstance,
                        ),
                      CupertinoListTile(
                        key: const Key('receive-folder'),
                        backgroundColor: background,
                        leading: Icon(_folderId == null ? LucideIcons.house : LucideIcons.folder, color: primary),
                        title: Text(l10n.receiveFolder),
                        additionalInfo: Text(folderLabel),
                        trailing: const CupertinoListTileChevron(),
                        onTap: _busy || tree == null ? null : _pickFolder,
                      ),
                    ],
                  ),
                  FormError(_error),
                  PrimaryButton(
                    key: const Key('receive-save'),
                    label: l10n.receiveSave,
                    busyLabel: _busy
                        ? (progress == null ? l10n.receiveSavingText : l10n.receiveSaving(progress.$1, progress.$2))
                        : null,
                    onPressed: _hasContent ? _save : null,
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// 一个文件：小图或图标、名称、大小（不合格的原因标红），右边「去掉」
class _ItemTile extends StatelessWidget {
  const _ItemTile({
    super.key,
    required this.item,
    required this.thumb,
    required this.skip,
    required this.background,
    required this.secondary,
    required this.red,
    required this.primary,
    required this.reason,
    required this.removeLabel,
    required this.onRemove,
  });

  final SharedItem item;
  final Uint8List? thumb;
  final ShareSkip? skip;
  final Color background;
  final Color secondary;
  final Color red;
  final Color primary;
  final String? reason;
  final String removeLabel;
  final VoidCallback? onRemove;

  @override
  Widget build(BuildContext context) {
    final mime = item.mime ?? '';
    final kind = attachmentKindOf(mime);
    final icon = switch (kind) {
      'image' => LucideIcons.image,
      'video' => LucideIcons.film,
      'audio' => LucideIcons.music,
      _ => mime.startsWith('image/') ? LucideIcons.image : LucideIcons.file,
    };
    final thumb = this.thumb;
    final size = item.size;
    return CupertinoListTile(
      backgroundColor: background,
      leadingSize: 44,
      leading: ClipRRect(
        borderRadius: BorderRadius.circular(6),
        child: thumb != null
            ? Image.memory(thumb, width: 44, height: 44, fit: BoxFit.cover, gaplessPlayback: true)
            : ColoredBox(
                color: CupertinoColors.tertiarySystemFill.resolveFrom(context),
                child: SizedBox.square(dimension: 44, child: Icon(icon, size: 22, color: primary)),
              ),
      ),
      title: Text(
        item.name,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(color: skip == null ? null : red),
      ),
      subtitle: reason != null
          ? Text(reason!, maxLines: 2, style: TextStyle(color: red))
          : size == null
          ? null
          : Text(formatBytes(size), style: TextStyle(color: secondary)),
      trailing: Semantics(
        label: removeLabel,
        button: true,
        excludeSemantics: true,
        child: CupertinoButton(
          key: Key('receive-remove-${item.index}'),
          padding: EdgeInsets.zero,
          minimumSize: const Size(44, 44),
          onPressed: onRemove,
          child: Icon(LucideIcons.circleMinus, color: CupertinoColors.systemRed.resolveFrom(context)),
        ),
      ),
    );
  }
}

/// 标题按字符（码点）限长，和服务端一样
class _RuneLimit extends TextInputFormatter {
  _RuneLimit(this.max);

  final int max;

  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    if (newValue.text.runes.length <= max) return newValue;
    final text = String.fromCharCodes(newValue.text.runes.take(max));
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }
}
