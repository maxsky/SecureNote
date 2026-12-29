// 几句话连成一段、几项连成一串：中文直接连、项之间用顿号；英文句子之间空一格、项之间用逗号。
import '../../l10n/app_localizations.dart';

extension TextJoin on AppLocalizations {
  bool get _zh => localeName.startsWith('zh');

  /// 几句话连成一段（空的跳过）
  String sentences(Iterable<String> parts) => parts.where((part) => part.isNotEmpty).join(_zh ? '' : ' ');

  /// 几项连成一串
  String items(Iterable<String> parts) => parts.join(_zh ? '、' : ', ');
}
