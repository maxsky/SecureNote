// 按名称排序（文件夹名、笔记标题，docs/15-mobile-client.md 第 2.1 节），和 Web 的 compareNames
// （apps/web/app/features/notes/core/sorting.ts）一样：名称切成「一段汉字」「一段别的」交替的若干段，逐段比较，
// 不是汉字的段排在汉字前面（和文件管理器的习惯一致）；同类的段用系统的比较规则：中文按拼音、数字按数值、不分大小写。
// 比较规则在平台那一侧（MainActivity 的 securenote/collator，Android 的 ICU），这里拿每一段的排序键，逐字节比较。
import 'dart:convert';

import 'package:flutter/services.dart';

const _channel = MethodChannel('securenote/collator');

/// 一段汉字或一段别的
final _runs = RegExp(r'\p{Script=Han}+|[^\p{Script=Han}]+', unicode: true);
final _han = RegExp(r'^\p{Script=Han}', unicode: true);

class NameCollator {
  NameCollator({Future<List<Uint8List>?> Function(List<String> texts)? keys}) : _keys = keys ?? _platformKeys;

  final Future<List<Uint8List>?> Function(List<String> texts) _keys;

  /// 每一段的排序键。名称不多（文件夹、一个列表里的标题），一直留着
  final _cache = <String, Uint8List>{};

  static Future<List<Uint8List>?> _platformKeys(List<String> texts) async {
    try {
      return (await _channel.invokeListMethod<Uint8List>('keys', texts))?.toList();
    } on MissingPluginException {
      // 部件测试里没有平台那一侧
      return null;
    }
  }

  /// 排序之前调：把还没有排序键的段一次要来
  Future<void> prepare(Iterable<String> names) async {
    final missing = <String>{
      for (final name in names)
        for (final run in _runs.allMatches(name)) run[0]!,
    }..removeAll(_cache.keys);
    if (missing.isEmpty) return;
    final texts = missing.toList();
    final keys = await _keys(texts);
    for (var i = 0; i < texts.length; i++) {
      // 拿不到时退回小写的 UTF-8：顺序大致对，中文不按拼音
      _cache[texts[i]] = keys?[i] ?? Uint8List.fromList(utf8.encode(texts[i].toLowerCase()));
    }
  }

  int compare(String a, String b) {
    final x = _runs.allMatches(a).map((m) => m[0]!).toList();
    final y = _runs.allMatches(b).map((m) => m[0]!).toList();
    for (var i = 0; i < x.length && i < y.length; i++) {
      final hanX = _han.hasMatch(x[i]);
      if (hanX != _han.hasMatch(y[i])) return hanX ? 1 : -1;
      final order = _compareRuns(x[i], y[i]);
      if (order != 0) return order;
    }
    return x.length - y.length;
  }

  int _compareRuns(String a, String b) {
    final ka = _cache[a];
    final kb = _cache[b];
    if (ka == null || kb == null) return a.toLowerCase().compareTo(b.toLowerCase());
    for (var i = 0; i < ka.length && i < kb.length; i++) {
      if (ka[i] != kb[i]) return ka[i] - kb[i];
    }
    return ka.length - kb.length;
  }
}
