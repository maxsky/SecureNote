// 给一个条目换图标（M13 阶段 7 第 7 步）：自动匹配、首字母，或者本机图标包里的任意一个。搜索只在本机的索引里找，不发请求。
// 返回写进图标字段的值（'' 自动、'letter' 首字母、`<包>:<名字>`），取消返回 null。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/ui/grouped_list.dart';
import '../../domain/otp/icons/icon_library.dart';
import '../../domain/otp/icons/icon_pack.dart' show normalizeIconKey;
import '../../domain/otp/icons/otp_icons.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import 'otp_icon.dart';

Future<String?> pickOtpIcon(BuildContext context, {required String issuer, required String current}) =>
    Navigator.of(context).push<String>(
      CupertinoPageRoute(
        fullscreenDialog: true,
        builder: (_) => OtpIconPickerPage(issuer: issuer, current: current),
      ),
    );

/// 图标字段给人看的说法：自动、首字母，或者图标的名字
String otpIconLabel(AppLocalizations l10n, OtpIconLibrary? library, String issuer, String field) {
  if (field == otpIconLetter) return l10n.otpIconLetter;
  if (field.contains(':')) {
    final icon = library?.resolve(issuer, field);
    if (icon != null && icon.field == field) return icon.entry.title;
  }
  return l10n.otpIconAuto;
}

class OtpIconPickerPage extends ConsumerStatefulWidget {
  const OtpIconPickerPage({super.key, required this.issuer, required this.current});

  final String issuer;
  final String current;

  @override
  ConsumerState<OtpIconPickerPage> createState() => _OtpIconPickerPageState();
}

class _OtpIconPickerPageState extends ConsumerState<OtpIconPickerPage> {
  var _query = '';

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final library = ref.watch(otpIconsProvider).value ?? OtpIconLibrary.empty;
    final secondary = CupertinoColors.secondaryLabel.resolveFrom(context);
    final details = OtpItemDetails(kind: OtpRecordKind.account, issuer: widget.issuer);
    final grid = SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 88, mainAxisExtent: 92);

    final slivers = <Widget>[
      SliverToBoxAdapter(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
          child: CupertinoSearchTextField(
            key: const Key('otp-icon-search'),
            placeholder: l10n.otpIconSearch,
            // 搜的是网站名：不让输入法学了去（和列表的搜索框一样）
            autocorrect: false,
            enableIMEPersonalizedLearning: false,
            onChanged: (value) => setState(() => _query = value),
          ),
        ),
      ),
    ];
    if (_query.trim().isEmpty) {
      // 自动、首字母，再是按发行方搜到的。两个包都有的同一个网站只留前面那个包的（另一个在下面它自己的包里）
      final titles = <String>{};
      final suggested = widget.issuer.trim().isEmpty
          ? const <OtpIconRef>[]
          : [
              for (final icon in library.search(widget.issuer))
                if (titles.add(normalizeIconKey(icon.entry.title))) icon,
            ].take(12).toList();
      slivers.add(
        SliverGrid.count(
          crossAxisCount: 4,
          childAspectRatio: 88 / 92,
          children: [
            _Cell(
              key: const Key('otp-icon-auto'),
              label: l10n.otpIconAuto,
              selected: widget.current == otpIconAuto,
              onTap: () => Navigator.pop(context, otpIconAuto),
              child: OtpItemIcon(details: details, size: 44),
            ),
            _Cell(
              key: const Key('otp-icon-letter'),
              label: l10n.otpIconLetter,
              selected: widget.current == otpIconLetter,
              onTap: () => Navigator.pop(context, otpIconLetter),
              child: OtpInitialIcon(name: widget.issuer, size: 44),
            ),
          ],
        ),
      );
      if (library.isEmpty) {
        slivers.add(SliverToBoxAdapter(child: _Note(l10n.otpIconNoPacks, color: secondary)));
      } else {
        if (suggested.isNotEmpty) {
          slivers
            ..add(SliverToBoxAdapter(child: _Header(l10n.otpIconSuggested)))
            ..add(_grid(grid, suggested));
        }
        for (final pack in library.packs) {
          final all = [for (final entry in pack.entries) OtpIconRef(pack, entry)];
          slivers
            ..add(SliverToBoxAdapter(child: _Header('${pack.name} · ${l10n.otpIconCount(all.length)}')))
            ..add(_grid(grid, all));
        }
      }
    } else {
      // 按包分开放，各带包名：两个包都有的网站看得出哪个是哪个包的
      final found = library.search(_query);
      if (found.isEmpty) slivers.add(SliverToBoxAdapter(child: _Note(l10n.otpIconNotFound, color: secondary)));
      for (final pack in library.packs) {
        final inPack = [
          for (final icon in found)
            if (icon.pack.id == pack.id) icon,
        ];
        if (inPack.isEmpty) continue;
        slivers
          ..add(SliverToBoxAdapter(child: _Header('${pack.name} · ${l10n.otpIconCount(inPack.length)}')))
          ..add(_grid(grid, inPack));
      }
    }

    return CupertinoPageScaffold(
      key: const Key('otp-icon-picker'),
      backgroundColor: CupertinoColors.systemGroupedBackground,
      navigationBar: CupertinoNavigationBar(
        middle: Text(l10n.otpFieldIcon),
        leading: CupertinoButton(
          padding: EdgeInsets.zero,
          onPressed: () => Navigator.pop(context),
          child: Text(l10n.cancel),
        ),
      ),
      child: SafeArea(
        child: CustomScrollView(keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag, slivers: slivers),
      ),
    );
  }

  Widget _grid(SliverGridDelegate delegate, List<OtpIconRef> icons) => SliverPadding(
    padding: const EdgeInsets.symmetric(horizontal: 8),
    sliver: SliverGrid.builder(
      gridDelegate: delegate,
      itemCount: icons.length,
      itemBuilder: (context, i) {
        final icon = icons[i];
        return _Cell(
          key: Key('otp-icon-${icon.field}'),
          label: icon.entry.title,
          selected: widget.current == icon.field,
          onTap: () => Navigator.pop(context, icon.field),
          child: OtpIconImage(icon: icon, fallbackName: icon.entry.title, size: 44),
        );
      },
    ),
  );
}

class _Cell extends StatelessWidget {
  const _Cell({super.key, required this.label, required this.selected, required this.onTap, required this.child});

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final primary = CupertinoTheme.of(context).primaryColor;
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(6),
          child: Column(
            children: [
              Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  border: Border.all(color: selected ? primary : const Color(0x00000000), width: 2),
                ),
                child: child,
              ),
              const SizedBox(height: 4),
              ExcludeSemantics(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 11, color: selected ? primary : null),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Header extends StatelessWidget {
  const _Header(this.text);

  final String text;

  @override
  Widget build(BuildContext context) =>
      Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 4), child: SectionText.header(text));
}

class _Note extends StatelessWidget {
  const _Note(this.text, {required this.color});

  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
    child: Text(text, style: TextStyle(fontSize: 14, color: color)),
  );
}
