// 普通区和私密笔记本（M11，docs/15-mobile-client.md 第 4.2 节）。列表、文件夹、回收站、搜索、笔记页两边共用一套，
// 由页面所在的「空间」决定读写哪一边：普通区直接查本地库，私密笔记本读解锁期间内存里解开的那一份、写的时候先加密。
// 思路和 Web 的 provideLibrarySpace 一样（D30）。
import 'package:flutter/widgets.dart';

enum Space {
  normal,
  vault;

  /// 待推送队列、同步通知里的作用域
  String get scope => name;
}

/// 下面的页面属于哪个空间。路由按地址放（/vault 下面的是私密笔记本），没有的是普通区
class SpaceScope extends InheritedWidget {
  const SpaceScope({super.key, required this.space, required super.child});

  final Space space;

  static Space of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<SpaceScope>()?.space ?? Space.normal;

  @override
  bool updateShouldNotify(SpaceScope oldWidget) => oldWidget.space != space;
}

/// 这个空间里的地址：私密笔记本的在 /vault 下面（`/` → `/vault`，`/notes/x` → `/vault/notes/x`）
String spacePath(Space space, String path) {
  if (space == Space.normal) return path;
  return path == '/' ? '/vault' : '/vault$path';
}
