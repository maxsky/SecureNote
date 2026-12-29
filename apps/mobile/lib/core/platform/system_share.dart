// 把一段文字交给系统的分享面板（share_plus）：分享链接创建好之后「发送给…」（2026-12-01 定的，D37）。
// 部件测试里没有平台那一侧，换成假的。
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:share_plus/share_plus.dart';

part 'system_share.g.dart';

typedef SystemShare = Future<void> Function(String text);

@Riverpod(keepAlive: true)
SystemShare systemShare(Ref ref) => (text) async {
  await SharePlus.instance.share(ShareParams(text: text));
};
