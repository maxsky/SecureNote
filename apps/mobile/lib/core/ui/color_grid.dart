// 选颜色的面板（文字颜色和高亮共用，和移动 Web 的 ColorSheet 一样：上面一排预设，下面是自定义的颜色，最后是「去掉」）。
// Cupertino 没有取色器，自定义的颜色用一张色块网格选（2026-12-01 定的，D37）：一行灰阶，加 12 种色相 × 5 档深浅，
// 点一下就生效。
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// 网格里的颜色，按行排：第一行是灰阶（白到黑），下面每行一档深浅，每行 12 种色相
final List<List<String>> colorGridRows = () {
  String hex(Color color) => '#${(color.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';
  final rows = <List<String>>[
    [for (var i = 0; i < 12; i++) hex(HSLColor.fromAHSL(1, 0, 0, 1 - i / 11).toColor())],
  ];
  // 由浅到深；中间那一档是饱和度最高的「原色」
  const levels = [(0.85, 0.9), (0.7, 0.85), (0.5, 1.0), (0.36, 0.85), (0.22, 0.8)];
  for (final (lightness, saturation) in levels) {
    rows.add([for (var h = 0; h < 12; h++) hex(HSLColor.fromAHSL(1, h * 30.0, saturation, lightness).toColor())]);
  }
  return rows;
}();

Color colorFromHex(String hex) => Color(0xFF000000 | int.parse(hex.substring(1), radix: 16));

class ColorGrid extends StatelessWidget {
  const ColorGrid({super.key, required this.selected, required this.onPick, this.keyPrefix = 'color-grid'});

  /// 此刻的颜色（`#rrggbb`），不在网格里时没有格子是选中的
  final String? selected;
  final ValueChanged<String> onPick;
  final String keyPrefix;

  @override
  Widget build(BuildContext context) {
    final border = CupertinoColors.label.resolveFrom(context);
    return ClipRRect(
      borderRadius: BorderRadius.circular(8),
      child: Column(
        children: [
          for (final row in colorGridRows)
            Row(
              children: [
                for (final hex in row)
                  Expanded(
                    child: AspectRatio(
                      aspectRatio: 1,
                      child: Semantics(
                        button: true,
                        selected: hex == selected?.toLowerCase(),
                        label: hex,
                        child: GestureDetector(
                          key: Key('$keyPrefix-$hex'),
                          onTap: () => onPick(hex),
                          child: DecoratedBox(
                            decoration: BoxDecoration(
                              color: colorFromHex(hex),
                              border: hex == selected?.toLowerCase() ? Border.all(color: border, width: 2.5) : null,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
        ],
      ),
    );
  }
}

/// 颜色面板选了什么：预设的名字、`#rrggbb`，或者 null（去掉）
class PickedColor {
  const PickedColor(this.value);

  final String? value;
}

/// 从底部弹出选颜色的面板。取消时返回 null
Future<PickedColor?> showColorSheet(
  BuildContext context, {
  required String title,
  required List<String> presets,
  required Color? Function(String name) swatch,
  required String Function(String name) label,
  required String? current,
  required String customLabel,
  required String noneLabel,
  required String cancelLabel,
  required String keyPrefix,
}) {
  return showCupertinoModalPopup<PickedColor>(
    context: context,
    builder: (context) {
      final check = CupertinoColors.white;
      final custom = current != null && current.startsWith('#') ? current : null;
      return CupertinoPopupSurface(
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
            child: Column(
              key: Key('$keyPrefix-panel'),
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  title,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 14),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    for (final name in presets)
                      Semantics(
                        button: true,
                        selected: current == name,
                        label: label(name),
                        child: GestureDetector(
                          key: Key('$keyPrefix-$name'),
                          onTap: () => Navigator.pop(context, PickedColor(name)),
                          child: Container(
                            width: 36,
                            height: 36,
                            decoration: BoxDecoration(color: swatch(name), shape: BoxShape.circle),
                            child: current == name ? Icon(LucideIcons.check, size: 18, color: check) : null,
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 16),
                Text(
                  customLabel,
                  style: TextStyle(fontSize: 13, color: CupertinoColors.secondaryLabel.resolveFrom(context)),
                ),
                const SizedBox(height: 8),
                ColorGrid(
                  selected: custom,
                  keyPrefix: '$keyPrefix-custom',
                  onPick: (hex) => Navigator.pop(context, PickedColor(hex)),
                ),
                const SizedBox(height: 12),
                CupertinoButton.tinted(
                  key: Key('$keyPrefix-none'),
                  onPressed: () => Navigator.pop(context, const PickedColor(null)),
                  child: Text(noneLabel),
                ),
                CupertinoButton(onPressed: () => Navigator.pop(context), child: Text(cancelLabel)),
              ],
            ),
          ),
        ),
      );
    },
  );
}
