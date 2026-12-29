// 恢复密钥逐个画字符（docs/20-otp-authenticator-plan.md 第 4.2 节）：字形编号放在原生内存里，画的时候一个一个读出来，
// 用事先排好版的 32 个单字（字母表里的常量）画上去，不拼成字符串、不交给 Text。读屏只念「恢复密钥，11 组」，不念内容。
//
// 显示新的恢复密钥（OTPWard 的 recoveryGlyphs，3 列或 2 列、带序号，排法在 core/ui/recovery_key_grid.dart）、App 自带键盘的
// 回显都用它。回显不在 Dart 里另存：画的时候从 OTPWard 的输入缓冲区逐个取码值（OtpWardPort.inputChar），查表换成字形编号
// （[GlyphIndex]）。
// 字母表可以换：手动输入种子时是 RFC 4648 的 Base32（阶段 7）。
import 'dart:typed_data';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/rendering.dart';

import '../../core/ui/recovery_key_grid.dart';
import '../../domain/otp/otp_ward.dart' show OtpWardPort, RecoveryGlyphs;

/// 第 i 个字符的字形编号（0 到 31）；还没有（回显里没输到）时为 null
typedef GlyphAt = int? Function(int i);

/// 码值换字形编号：ASCII 的 128 项查表，不建字符串。不在字母表里的码值当作没有
class GlyphIndex {
  GlyphIndex(String alphabet) {
    _table.fillRange(0, _table.length, -1);
    for (var i = 0; i < alphabet.length; i++) {
      _table[alphabet.codeUnitAt(i)] = i;
    }
  }

  static final recovery = GlyphIndex(RecoveryGlyphs.alphabet);

  final _table = Int8List(128);

  int? of(int? char) {
    if (char == null || char < 0 || char >= _table.length) return null;
    final index = _table[char];
    return index < 0 ? null : index;
  }

  /// App 自带键盘的回显：输了 [typed] 个，第 i 个从 OTPWard 的输入缓冲区取
  GlyphAt typed(OtpWardPort ward, int typed) =>
      (i) => i >= typed ? null : of(ward.inputChar(i));
}

/// 排好版的单字，按字号、颜色、缩放缓存
class _Glyphs {
  _Glyphs(this.alphabet, this.style, this.scaler);

  final String alphabet;
  final TextStyle style;
  final TextScaler scaler;
  final _painters = <int, TextPainter>{};
  TextPainter? _blank;

  TextPainter _layout(String text) => TextPainter(
    text: TextSpan(text: text, style: style),
    textDirection: TextDirection.ltr,
    textScaler: scaler,
  )..layout();

  TextPainter glyph(int index) => _painters.putIfAbsent(index, () => _layout(alphabet.substring(index, index + 1)));

  TextPainter get blank => _blank ??= _layout('·');

  /// 一个字符格的大小（等宽字体，用 W 量）
  Size get cell => glyph(alphabet.indexOf('W')).size;

  /// 基线离顶上多远：每个字都画在 y = 0，同一个字体、字号，基线都一样
  double get baseline => glyph(alphabet.indexOf('W')).computeDistanceToActualBaseline(TextBaseline.alphabetic);

  void dispose() {
    for (final painter in _painters.values) {
      painter.dispose();
    }
    _blank?.dispose();
  }
}

class _GlyphPainter extends CustomPainter {
  _GlyphPainter({
    required this.glyphs,
    required this.at,
    required this.from,
    required this.count,
    required this.spacing,
    super.repaint,
  });

  final _Glyphs glyphs;
  final GlyphAt at;
  final int from;
  final int count;
  final double spacing;

  @override
  void paint(Canvas canvas, Size size) {
    final cell = glyphs.cell;
    var x = 0.0;
    for (var i = 0; i < count; i++) {
      final index = at(from + i);
      final painter = index == null ? glyphs.blank : glyphs.glyph(index);
      painter.paint(canvas, Offset(x + (cell.width - painter.width) / 2, 0));
      x += cell.width + spacing;
    }
  }

  @override
  bool shouldRepaint(_GlyphPainter old) =>
      old.at != at || old.from != from || old.count != count || old.glyphs != glyphs || old.spacing != spacing;
}

/// 一排字符：第 [from] 个起的 [count] 个。[repaint] 变了就重画（回显）。
/// 和文字一样报出基线，放在按基线对齐的 Row 里能和旁边的 Text 对齐
class GlyphRun extends StatefulWidget {
  const GlyphRun({
    super.key,
    required this.at,
    required this.from,
    required this.count,
    this.style,
    this.spacing = 2,
    this.repaint,
    this.alphabet = RecoveryGlyphs.alphabet,
  });

  /// 字形编号对应的字符（要有 W，用它量字符格）
  final String alphabet;
  final GlyphAt at;
  final int from;
  final int count;
  final TextStyle? style;
  final double spacing;
  final Listenable? repaint;

  @override
  State<GlyphRun> createState() => _GlyphRunState();
}

class _GlyphRunState extends State<GlyphRun> {
  _Glyphs? _glyphs;

  @override
  void dispose() {
    _glyphs?.dispose();
    super.dispose();
  }

  _Glyphs _glyphsFor(TextStyle style, TextScaler scaler) {
    final current = _glyphs;
    if (current != null && current.alphabet == widget.alphabet && current.style == style && current.scaler == scaler) {
      return current;
    }
    current?.dispose();
    return _glyphs = _Glyphs(widget.alphabet, style, scaler);
  }

  @override
  Widget build(BuildContext context) {
    final base = CupertinoTheme.of(context).textTheme.textStyle;
    final style = base.merge(const TextStyle(fontFamily: 'monospace', fontSize: 18, height: 1.3)).merge(widget.style);
    final glyphs = _glyphsFor(style, MediaQuery.textScalerOf(context));
    final cell = glyphs.cell;
    final width = widget.count * (cell.width + widget.spacing) - widget.spacing;
    return _ReportBaseline(
      distance: glyphs.baseline,
      child: CustomPaint(
        size: Size(width, cell.height),
        painter: _GlyphPainter(
          glyphs: glyphs,
          at: widget.at,
          from: widget.from,
          count: widget.count,
          spacing: widget.spacing,
          repaint: widget.repaint,
        ),
      ),
    );
  }
}

/// 给没有文字的子节点报一条基线（离顶上 [distance]）
class _ReportBaseline extends SingleChildRenderObjectWidget {
  const _ReportBaseline({required this.distance, required super.child});

  final double distance;

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderReportBaseline(distance);

  @override
  void updateRenderObject(BuildContext context, _RenderReportBaseline renderObject) {
    renderObject.distance = distance;
  }
}

class _RenderReportBaseline extends RenderProxyBox {
  _RenderReportBaseline(this._distance);

  double _distance;

  set distance(double value) {
    if (value == _distance) return;
    _distance = value;
    markNeedsLayout();
  }

  @override
  double? computeDistanceToActualBaseline(TextBaseline baseline) => _distance;

  @override
  double? computeDryBaseline(BoxConstraints constraints, TextBaseline baseline) => _distance;
}

/// 整个恢复密钥：11 组，每组 5 个，按放得下的列数排（3 列或 2 列）、带序号（[RecoveryKeyGrid]），组间不画短横线
class RecoveryKeyGlyphs extends StatelessWidget {
  const RecoveryKeyGlyphs({super.key, required this.glyphs, required this.label});

  final RecoveryGlyphs glyphs;

  /// 读屏念的（不念内容）
  final String label;

  @override
  Widget build(BuildContext context) {
    int? at(int i) => glyphs.disposed ? null : glyphs[i];
    return Semantics(
      label: label,
      child: ExcludeSemantics(
        child: RecoveryKeyGrid(
          key: const Key('otp-recovery-key'),
          groups: RecoveryGlyphs.groups,
          group: (group) => GlyphRun(
            at: at,
            from: group * RecoveryGlyphs.groupLength,
            count: RecoveryGlyphs.groupLength,
            style: RecoveryKeyGrid.groupStyle,
          ),
        ),
      ),
    );
  }
}
