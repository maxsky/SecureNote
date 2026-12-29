// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'otp_items.dart';

// **************************************************************************
// RiverpodGenerator
// **************************************************************************

// GENERATED CODE - DO NOT MODIFY BY HAND
// ignore_for_file: type=lint, type=warning
/// 解锁时本地库里的条目（要彻底删除、等着推送的那些不算）

@ProviderFor(otpRows)
final otpRowsProvider = OtpRowsProvider._();

/// 解锁时本地库里的条目（要彻底删除、等着推送的那些不算）

final class OtpRowsProvider
    extends $FunctionalProvider<AsyncValue<List<OtpItemRow>>, List<OtpItemRow>, Stream<List<OtpItemRow>>>
    with $FutureModifier<List<OtpItemRow>>, $StreamProvider<List<OtpItemRow>> {
  /// 解锁时本地库里的条目（要彻底删除、等着推送的那些不算）
  OtpRowsProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpRowsProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpRowsHash();

  @$internal
  @override
  $StreamProviderElement<List<OtpItemRow>> $createElement($ProviderPointer pointer) => $StreamProviderElement(pointer);

  @override
  Stream<List<OtpItemRow>> create(Ref ref) {
    return otpRows(ref);
  }
}

String _$otpRowsHash() => r'4a517280006740e015c7216f0c1f94a881a83e0c';

/// 排好的列表：每条只解开排序要用的几项

@ProviderFor(otpListing)
final otpListingProvider = OtpListingProvider._();

/// 排好的列表：每条只解开排序要用的几项

final class OtpListingProvider extends $FunctionalProvider<OtpListing, OtpListing, OtpListing>
    with $Provider<OtpListing> {
  /// 排好的列表：每条只解开排序要用的几项
  OtpListingProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpListingProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpListingHash();

  @$internal
  @override
  $ProviderElement<OtpListing> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  OtpListing create(Ref ref) {
    return otpListing(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpListing value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpListing>(value));
  }
}

String _$otpListingHash() => r'bd36a4abe8c75f8071f99e1f387c966d933caa08';

/// 一条的显示字段：那一行画出来时才解开，行不在了就丢掉（自动销毁）

@ProviderFor(otpDetails)
final otpDetailsProvider = OtpDetailsFamily._();

/// 一条的显示字段：那一行画出来时才解开，行不在了就丢掉（自动销毁）

final class OtpDetailsProvider extends $FunctionalProvider<OtpItemDetails?, OtpItemDetails?, OtpItemDetails?>
    with $Provider<OtpItemDetails?> {
  /// 一条的显示字段：那一行画出来时才解开，行不在了就丢掉（自动销毁）
  OtpDetailsProvider._({required OtpDetailsFamily super.from, required String super.argument})
    : super(
        retry: null,
        name: r'otpDetailsProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpDetailsHash();

  @override
  String toString() {
    return r'otpDetailsProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  $ProviderElement<OtpItemDetails?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  OtpItemDetails? create(Ref ref) {
    final argument = this.argument as String;
    return otpDetails(ref, argument);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpItemDetails? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpItemDetails?>(value));
  }

  @override
  bool operator ==(Object other) {
    return other is OtpDetailsProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$otpDetailsHash() => r'71d690b04b5906676e024d9a2774743e79cf8711';

/// 一条的显示字段：那一行画出来时才解开，行不在了就丢掉（自动销毁）

final class OtpDetailsFamily extends $Family with $FunctionalFamilyOverride<OtpItemDetails?, String> {
  OtpDetailsFamily._()
    : super(
        retry: null,
        name: r'otpDetailsProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 一条的显示字段：那一行画出来时才解开，行不在了就丢掉（自动销毁）

  OtpDetailsProvider call(String id) => OtpDetailsProvider._(argument: id, from: this);

  @override
  String toString() => r'otpDetailsProvider';
}

@ProviderFor(OtpDisplay)
final otpDisplayProvider = OtpDisplayProvider._();

final class OtpDisplayProvider extends $NotifierProvider<OtpDisplay, OtpDisplaySettings> {
  OtpDisplayProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpDisplayProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpDisplayHash();

  @$internal
  @override
  OtpDisplay create() => OtpDisplay();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpDisplaySettings value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpDisplaySettings>(value));
  }
}

String _$otpDisplayHash() => r'44a395f7b2a278037b3c5e593ab13879d9492244';

abstract class _$OtpDisplay extends $Notifier<OtpDisplaySettings> {
  OtpDisplaySettings build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<OtpDisplaySettings, OtpDisplaySettings>;
    final element =
        ref.element
            as $ClassProviderElement<
              AnyNotifier<OtpDisplaySettings, OtpDisplaySettings>,
              OtpDisplaySettings,
              Object?,
              Object?
            >;
    return element.handleCreate(ref, build);
  }
}

/// 不直接显示时，点一下显示出来的那几条：[duration] 后自动藏起来，上锁、离开页面时全部藏起来。
/// 藏着的那条不算码（种子不解开）

@ProviderFor(OtpRevealed)
final otpRevealedProvider = OtpRevealedProvider._();

/// 不直接显示时，点一下显示出来的那几条：[duration] 后自动藏起来，上锁、离开页面时全部藏起来。
/// 藏着的那条不算码（种子不解开）
final class OtpRevealedProvider extends $NotifierProvider<OtpRevealed, Set<String>> {
  /// 不直接显示时，点一下显示出来的那几条：[duration] 后自动藏起来，上锁、离开页面时全部藏起来。
  /// 藏着的那条不算码（种子不解开）
  OtpRevealedProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpRevealedProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpRevealedHash();

  @$internal
  @override
  OtpRevealed create() => OtpRevealed();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(Set<String> value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<Set<String>>(value));
  }
}

String _$otpRevealedHash() => r'f4c149067f26abf759d7587702553f8c996041f2';

/// 不直接显示时，点一下显示出来的那几条：[duration] 后自动藏起来，上锁、离开页面时全部藏起来。
/// 藏着的那条不算码（种子不解开）

abstract class _$OtpRevealed extends $Notifier<Set<String>> {
  Set<String> build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<Set<String>, Set<String>>;
    final element =
        ref.element as $ClassProviderElement<AnyNotifier<Set<String>, Set<String>>, Set<String>, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 这一条现在显示不显示验证码

@ProviderFor(otpCodeShown)
final otpCodeShownProvider = OtpCodeShownFamily._();

/// 这一条现在显示不显示验证码

final class OtpCodeShownProvider extends $FunctionalProvider<bool, bool, bool> with $Provider<bool> {
  /// 这一条现在显示不显示验证码
  OtpCodeShownProvider._({required OtpCodeShownFamily super.from, required String super.argument})
    : super(
        retry: null,
        name: r'otpCodeShownProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpCodeShownHash();

  @override
  String toString() {
    return r'otpCodeShownProvider'
        ''
        '($argument)';
  }

  @$internal
  @override
  $ProviderElement<bool> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  bool create(Ref ref) {
    final argument = this.argument as String;
    return otpCodeShown(ref, argument);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(bool value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<bool>(value));
  }

  @override
  bool operator ==(Object other) {
    return other is OtpCodeShownProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$otpCodeShownHash() => r'5db65e6fe4ebc881ff0f215088bc8ae6471a83db';

/// 这一条现在显示不显示验证码

final class OtpCodeShownFamily extends $Family with $FunctionalFamilyOverride<bool, String> {
  OtpCodeShownFamily._()
    : super(
        retry: null,
        name: r'otpCodeShownProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 这一条现在显示不显示验证码

  OtpCodeShownProvider call(String id) => OtpCodeShownProvider._(argument: id, from: this);

  @override
  String toString() => r'otpCodeShownProvider';
}

/// 算验证码用的 Unix 时间（秒），每秒走一次；只在有人看着时走。和服务器对上时了按服务器时间，没对上按手机的时间
/// （otp_time.dart）

@ProviderFor(OtpClock)
final otpClockProvider = OtpClockProvider._();

/// 算验证码用的 Unix 时间（秒），每秒走一次；只在有人看着时走。和服务器对上时了按服务器时间，没对上按手机的时间
/// （otp_time.dart）
final class OtpClockProvider extends $NotifierProvider<OtpClock, int> {
  /// 算验证码用的 Unix 时间（秒），每秒走一次；只在有人看着时走。和服务器对上时了按服务器时间，没对上按手机的时间
  /// （otp_time.dart）
  OtpClockProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpClockProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpClockHash();

  @$internal
  @override
  OtpClock create() => OtpClock();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(int value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<int>(value));
  }
}

String _$otpClockHash() => r'e75b5890cb2289311092726b24fb7c2d94402668';

/// 算验证码用的 Unix 时间（秒），每秒走一次；只在有人看着时走。和服务器对上时了按服务器时间，没对上按手机的时间
/// （otp_time.dart）

abstract class _$OtpClock extends $Notifier<int> {
  int build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<int, int>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<int, int>, int, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 第 [counter] 个周期的验证码（周期开头的那一刻算）。周期换了才重算。还在和服务器对时的时候不算

@ProviderFor(otpCode)
final otpCodeProvider = OtpCodeFamily._();

/// 第 [counter] 个周期的验证码（周期开头的那一刻算）。周期换了才重算。还在和服务器对时的时候不算

final class OtpCodeProvider extends $FunctionalProvider<String?, String?, String?> with $Provider<String?> {
  /// 第 [counter] 个周期的验证码（周期开头的那一刻算）。周期换了才重算。还在和服务器对时的时候不算
  OtpCodeProvider._({required OtpCodeFamily super.from, required (String, int) super.argument})
    : super(
        retry: null,
        name: r'otpCodeProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpCodeHash();

  @override
  String toString() {
    return r'otpCodeProvider'
        ''
        '$argument';
  }

  @$internal
  @override
  $ProviderElement<String?> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  String? create(Ref ref) {
    final argument = this.argument as (String, int);
    return otpCode(ref, argument.$1, argument.$2);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(String? value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<String?>(value));
  }

  @override
  bool operator ==(Object other) {
    return other is OtpCodeProvider && other.argument == argument;
  }

  @override
  int get hashCode {
    return argument.hashCode;
  }
}

String _$otpCodeHash() => r'295e5d85d58213269fa81e38694a3cdc2d34cf64';

/// 第 [counter] 个周期的验证码（周期开头的那一刻算）。周期换了才重算。还在和服务器对时的时候不算

final class OtpCodeFamily extends $Family with $FunctionalFamilyOverride<String?, (String, int)> {
  OtpCodeFamily._()
    : super(
        retry: null,
        name: r'otpCodeProvider',
        dependencies: null,
        $allTransitiveDependencies: null,
        isAutoDispose: true,
      );

  /// 第 [counter] 个周期的验证码（周期开头的那一刻算）。周期换了才重算。还在和服务器对时的时候不算

  OtpCodeProvider call(String id, int counter) => OtpCodeProvider._(argument: (id, counter), from: this);

  @override
  String toString() => r'otpCodeProvider';
}

/// 本机改动：OTPWard 给出新的密文，写进本地库，稍后推送

@ProviderFor(otpEditor)
final otpEditorProvider = OtpEditorProvider._();

/// 本机改动：OTPWard 给出新的密文，写进本地库，稍后推送

final class OtpEditorProvider extends $FunctionalProvider<OtpEditor, OtpEditor, OtpEditor> with $Provider<OtpEditor> {
  /// 本机改动：OTPWard 给出新的密文，写进本地库，稍后推送
  OtpEditorProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpEditorProvider',
        isAutoDispose: false,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpEditorHash();

  @$internal
  @override
  $ProviderElement<OtpEditor> $createElement($ProviderPointer pointer) => $ProviderElement(pointer);

  @override
  OtpEditor create(Ref ref) {
    return otpEditor(ref);
  }

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(OtpEditor value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<OtpEditor>(value));
  }
}

String _$otpEditorHash() => r'be151f76b04b63366e3dbf45e0608d2ee4c639a8';

/// 验证码器还没看过的同步通知（解锁时才有：通知里的条目要解开才知道是哪一条），新的在前。
/// ref.watch 在这里同步调用，不放进 async* 的函数体：函数体要等有人订阅之后才开始跑，那时这个 provider 可能已经
/// 因为上锁、解锁换了一份，再用旧的 ref 会抛错（发布版走查时从设置切回「验证码」标签碰到过）

@ProviderFor(otpNotices)
final otpNoticesProvider = OtpNoticesProvider._();

/// 验证码器还没看过的同步通知（解锁时才有：通知里的条目要解开才知道是哪一条），新的在前。
/// ref.watch 在这里同步调用，不放进 async* 的函数体：函数体要等有人订阅之后才开始跑，那时这个 provider 可能已经
/// 因为上锁、解锁换了一份，再用旧的 ref 会抛错（发布版走查时从设置切回「验证码」标签碰到过）

final class OtpNoticesProvider
    extends $FunctionalProvider<AsyncValue<List<SyncNoticeRow>>, List<SyncNoticeRow>, Stream<List<SyncNoticeRow>>>
    with $FutureModifier<List<SyncNoticeRow>>, $StreamProvider<List<SyncNoticeRow>> {
  /// 验证码器还没看过的同步通知（解锁时才有：通知里的条目要解开才知道是哪一条），新的在前。
  /// ref.watch 在这里同步调用，不放进 async* 的函数体：函数体要等有人订阅之后才开始跑，那时这个 provider 可能已经
  /// 因为上锁、解锁换了一份，再用旧的 ref 会抛错（发布版走查时从设置切回「验证码」标签碰到过）
  OtpNoticesProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpNoticesProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpNoticesHash();

  @$internal
  @override
  $StreamProviderElement<List<SyncNoticeRow>> $createElement($ProviderPointer pointer) =>
      $StreamProviderElement(pointer);

  @override
  Stream<List<SyncNoticeRow>> create(Ref ref) {
    return otpNotices(ref);
  }
}

String _$otpNoticesHash() => r'80e717383c5e324f9cfca3f38c2902cb83cfa253';

/// 列表在「调整顺序」：每处的账号带着拖动的把手，点、左滑都不起作用

@ProviderFor(OtpReordering)
final otpReorderingProvider = OtpReorderingProvider._();

/// 列表在「调整顺序」：每处的账号带着拖动的把手，点、左滑都不起作用
final class OtpReorderingProvider extends $NotifierProvider<OtpReordering, bool> {
  /// 列表在「调整顺序」：每处的账号带着拖动的把手，点、左滑都不起作用
  OtpReorderingProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpReorderingProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpReorderingHash();

  @$internal
  @override
  OtpReordering create() => OtpReordering();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(bool value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<bool>(value));
  }
}

String _$otpReorderingHash() => r'1c08e2d99eacbfdfc2d87dd80bc1c80a82f1ba4d';

/// 列表在「调整顺序」：每处的账号带着拖动的把手，点、左滑都不起作用

abstract class _$OtpReordering extends $Notifier<bool> {
  bool build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<bool, bool>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<bool, bool>, bool, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}

/// 解锁期间看着列表：「最近删除」里有满了保留天数的，就发起彻底删除（docs/06-crypto-spec.md 第 9.6 节，由 App 发起）。
/// 验证码器的页面开着时有人看着它

@ProviderFor(OtpExpiry)
final otpExpiryProvider = OtpExpiryProvider._();

/// 解锁期间看着列表：「最近删除」里有满了保留天数的，就发起彻底删除（docs/06-crypto-spec.md 第 9.6 节，由 App 发起）。
/// 验证码器的页面开着时有人看着它
final class OtpExpiryProvider extends $NotifierProvider<OtpExpiry, void> {
  /// 解锁期间看着列表：「最近删除」里有满了保留天数的，就发起彻底删除（docs/06-crypto-spec.md 第 9.6 节，由 App 发起）。
  /// 验证码器的页面开着时有人看着它
  OtpExpiryProvider._()
    : super(
        from: null,
        argument: null,
        retry: null,
        name: r'otpExpiryProvider',
        isAutoDispose: true,
        dependencies: null,
        $allTransitiveDependencies: null,
      );

  @override
  String debugGetCreateSourceHash() => _$otpExpiryHash();

  @$internal
  @override
  OtpExpiry create() => OtpExpiry();

  /// {@macro riverpod.override_with_value}
  Override overrideWithValue(void value) {
    return $ProviderOverride(origin: this, providerOverride: $SyncValueProvider<void>(value));
  }
}

String _$otpExpiryHash() => r'11a162a681d9cf4360d892f5ed438d9e1760ce60';

/// 解锁期间看着列表：「最近删除」里有满了保留天数的，就发起彻底删除（docs/06-crypto-spec.md 第 9.6 节，由 App 发起）。
/// 验证码器的页面开着时有人看着它

abstract class _$OtpExpiry extends $Notifier<void> {
  void build();
  @$mustCallSuper
  @override
  WhenComplete runBuild() {
    final ref = this.ref as $Ref<void, void>;
    final element = ref.element as $ClassProviderElement<AnyNotifier<void, void>, void, Object?, Object?>;
    return element.handleCreate(ref, build);
  }
}
