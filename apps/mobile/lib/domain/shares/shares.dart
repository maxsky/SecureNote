// 分享（主人侧，docs/12-sharing.md 第 8 节）：创建分享的表单（有效期的换算和校验，和 Web 的
// apps/web/app/features/shares/core/share-form.ts 一样）、调实例的接口、把失败换成界面要说的几种情况。
// 分享要联网：不经过本地库和同步，直接问服务端。限额和熔断只在 Web 的设置里改（2026-12-01 定的，D37）。
import 'package:riverpod_annotation/riverpod_annotation.dart';
import 'package:sn_api/sn_api.dart';

import '../instances/instance_api.dart';

part 'shares.g.dart';

/// 有效期的快捷选项（docs/12-sharing.md 第 2 节）
enum TtlPreset {
  hour(1),
  day(24),
  week(7 * 24),
  month(30 * 24),
  custom(null);

  const TtlPreset(this.hours);

  /// 「自定义」时为 null
  final int? hours;
}

enum TtlUnit { hours, days }

/// 访问密码最少几个字符（按字符算，不按字节）
const sharePasswordMinLength = 4;

/// 创建分享的表单。默认 7 天、不设密码、访问次数不限，「自定义」默认 3 天（和 Web 一样）
class ShareForm {
  const ShareForm({
    this.preset = TtlPreset.week,
    this.customValue = 3,
    this.customUnit = TtlUnit.days,
    this.password = '',
    this.maxViews,
  });

  final TtlPreset preset;

  /// 选了「自定义」时的数值和单位。没填时为 null
  final int? customValue;
  final TtlUnit customUnit;

  /// 空字符串表示不设密码
  final String password;

  /// null 表示不限
  final int? maxViews;

  ShareForm copyWith({
    TtlPreset? preset,
    int? Function()? customValue,
    TtlUnit? customUnit,
    String? password,
    int? Function()? maxViews,
  }) => ShareForm(
    preset: preset ?? this.preset,
    customValue: customValue == null ? this.customValue : customValue(),
    customUnit: customUnit ?? this.customUnit,
    password: password ?? this.password,
    maxViews: maxViews == null ? this.maxViews : maxViews(),
  );
}

/// 表单选的有效期是多少小时。「自定义」没填或小于 1 时返回 null
int? ttlHours(ShareForm form) {
  if (form.preset != TtlPreset.custom) return form.preset.hours;
  final value = form.customValue;
  if (value == null || value < 1) return null;
  return value * (form.customUnit == TtlUnit.days ? 24 : 1);
}

/// 快捷选项里哪些能选：超过「分享最长有效期」的不列出，「自定义」一直在。[maxTtlHours] 读不到时为 null，全列出
List<TtlPreset> availablePresets(int? maxTtlHours) => [
  for (final preset in TtlPreset.values)
    if (preset.hours == null || maxTtlHours == null || preset.hours! <= maxTtlHours) preset,
];

enum ShareFormError { ttlRequired, ttlTooLong, passwordTooShort }

/// 校验表单，得到要提交的内容。[maxTtlHours] 是设置里的「分享最长有效期」，读不到时为 null（由服务端把关）
({CreateShareRequest? request, ShareFormError? error}) toShareRequest(ShareForm form, int? maxTtlHours) {
  final hours = ttlHours(form);
  if (hours == null) return (request: null, error: ShareFormError.ttlRequired);
  if (maxTtlHours != null && hours > maxTtlHours) return (request: null, error: ShareFormError.ttlTooLong);
  if (form.password.isNotEmpty && form.password.runes.length < sharePasswordMinLength) {
    return (request: null, error: ShareFormError.passwordTooShort);
  }
  final views = form.maxViews;
  return (
    request: CreateShareRequest(
      expiresInHours: hours,
      password: form.password.isEmpty ? null : form.password,
      maxViews: views != null && views >= 1 ? views : null,
    ),
    error: null,
  );
}

/// 分享的接口失败时界面要说的几种情况
enum ShareFailureKind {
  /// 连不上实例
  offline,

  /// 会话失效、没有当前实例：要重新登录
  session,

  /// 同时有效的分享已达上限（[ShareFailure.max] 是上限）
  tooMany,

  /// 「分享页每日请求预算」是 0
  disabled,

  /// 有效期超过「分享最长有效期」（[ShareFailure.max] 是最长的小时数）
  ttlTooLong,

  /// 在回收站里
  inTrash,

  /// 服务器上没有这篇（还没传上去，或者在别处彻底删掉了）
  notOnServer,

  /// 其余：稍后再试
  other,
}

class ShareFailure {
  const ShareFailure(this.kind, {this.max});

  final ShareFailureKind kind;
  final int? max;
}

/// 把分享接口的失败换成界面要说的情况（和 Web 的 describeShareError 一样）
ShareFailure shareFailureOf(Object error) {
  if (error is NoSessionException) return const ShareFailure(ShareFailureKind.session);
  if (error is! ApiException) return const ShareFailure(ShareFailureKind.other);
  switch (error.kind) {
    case ApiFailureKind.network:
      return const ShareFailure(ShareFailureKind.offline);
    case ApiFailureKind.unauthenticated:
      return const ShareFailure(ShareFailureKind.session);
    case ApiFailureKind.api:
      break;
    case ApiFailureKind.cancelled:
    case ApiFailureKind.wrongOrigin:
    case ApiFailureKind.sessionLocked:
    case ApiFailureKind.unexpected:
      return const ShareFailure(ShareFailureKind.other);
  }
  final details = error.details;
  int? number(String key) => switch (details[key]) {
    final num value => value.toInt(),
    _ => null,
  };
  return switch (error.code) {
    'too_many_shares' => ShareFailure(ShareFailureKind.tooMany, max: number('max') ?? 0),
    'shares_disabled' => const ShareFailure(ShareFailureKind.disabled),
    'invalid_request' when number('max_hours') != null => ShareFailure(
      ShareFailureKind.ttlTooLong,
      max: number('max_hours'),
    ),
    'invalid_request' when error.status == 400 && !details.containsKey('issues') => const ShareFailure(
      ShareFailureKind.inTrash,
    ),
    'not_found' => const ShareFailure(ShareFailureKind.notOnServer),
    _ => const ShareFailure(ShareFailureKind.other),
  };
}

/// 分享的几个接口，用当前实例的会话
class SharesApi {
  SharesApi(this._call);

  final InstanceApiCall _call;

  /// 还没到期的分享，快到期的在前。给了 [noteId] 就只看那一篇的
  Future<ShareList> list({String? noteId}) => _call((api) => api.shares.listShares(noteId: noteId));

  /// 创建分享。返回的完整链接只出现这一次，服务器不保存
  Future<CreatedShare> create(String noteId, CreateShareRequest body) =>
      _call((api) => api.shares.createShare(id: noteId, body: body));

  Future<void> revoke(String id) => _call((api) => api.shares.revokeShare(id: id));

  /// 实例的限额（分享最长有效期、「分享页每日请求预算」）
  Future<Limits> limits() async => (await _call((api) => api.instance.getInstanceSettings())).limits;
}

@riverpod
SharesApi sharesApi(Ref ref) => SharesApi(ref.watch(instanceApiProvider));
