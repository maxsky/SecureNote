// 扫描二维码（M13 阶段 7，docs/15-mobile-client.md 第 6.10 节）：「+」→「扫描二维码」。
// 相机画面由原生那一侧（OtpScanner.kt）原地交给 OTPWard 找二维码，不经过 Dart；这里只收到「有了」「不是验证码的」
// 「打不开相机」，扫到账号后确认页替换掉这一页。Google Authenticator 的迁移码、换手机的码现在说明一下、过 3 秒接着扫。
// 第一次进来问相机权限（权限框、选图片开着时不算离开 App）；永久拒绝了给「打开系统设置」：离开 1 分钟内回来
// 不上锁、再查一次权限，超过 1 分钟验证码器上锁、这一页随之退出（2026-12-11 定的）。
// 离开这一页时清掉扫到却没用上的内容。
import 'dart:async';

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../core/platform/otp_platform.dart';
import '../../domain/otp/otp_session.dart';
import '../../domain/otp/otp_ward.dart';
import '../../l10n/app_localizations.dart';
import 'otp_add.dart';

/// OTPWard 的错误码（docs：otpward.h）：存不了的 otpauth 链接
const _errOtpauth = 26;

enum _Camera { asking, granted, denied, blocked, failed }

class OtpScanPage extends ConsumerStatefulWidget {
  const OtpScanPage({super.key, this.purpose = OtpScanPurpose.add});

  /// 为了什么扫（阶段 8）：添加账号、导入里扫导出码、授权新手机
  final OtpScanPurpose purpose;

  @override
  ConsumerState<OtpScanPage> createState() => _OtpScanPageState();
}

class _OtpScanPageState extends ConsumerState<OtpScanPage> {
  // 在 initState 里取好：dispose 时不能再用 ref
  late final OtpWardPort _ward;
  late final OtpPlatform _platform;
  late final OtpScannerEvents _events = OtpScannerEvents(
    ready: _ready,
    found: _found,
    rejected: _rejected,
    failed: () => _set(_Camera.failed),
  );

  _Camera _camera = _Camera.asking;
  OtpScannerControl? _control;
  bool _hasTorch = false;
  bool _torch = false;

  /// 扫到的种类不支持、二维码不是验证码的：替换提示，3 秒后换回来
  String? _notice;
  Timer? _noticeTimer;

  /// 扫到的账号交给了确认页（不清掉）
  bool _handedOff = false;

  /// 去了系统设置：回来时再查一次相机权限
  bool _inSettings = false;
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    _ward = ref.read(otpWardProvider);
    _platform = ref.read(otpPlatformProvider);
    _lifecycle = AppLifecycleListener(onResume: _resumed);
    unawaited(_ask());
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _noticeTimer?.cancel();
    if (!_handedOff) _ward.scanClear();
    super.dispose();
  }

  void _set(_Camera camera) {
    if (mounted) setState(() => _camera = camera);
  }

  Future<void> _ask() async {
    final OtpCameraPermission permission;
    try {
      permission = await ref.read(otpSessionProvider.notifier).whileAway(_platform.requestCamera);
    } catch (_) {
      return _set(_Camera.failed);
    }
    _set(switch (permission) {
      OtpCameraPermission.granted => _Camera.granted,
      OtpCameraPermission.denied => _Camera.denied,
      OtpCameraPermission.blocked => _Camera.blocked,
    });
  }

  /// 去系统设置：这次离开 1 分钟后才锁（不算 App 自己打开的系统界面，那种最长 15 分钟）
  Future<void> _openSettings() async {
    ref.read(otpSessionProvider.notifier).allowBriefAbsence(OtpSession.settingsGrace);
    _inSettings = true;
    try {
      await _platform.openAppSettings();
    } catch (_) {
      _inSettings = false;
    }
  }

  void _resumed() {
    if (!_inSettings || !mounted) return;
    _inSettings = false;
    unawaited(_ask());
  }

  void _ready(OtpScannerControl control, {required bool torch}) {
    if (!mounted) return;
    setState(() {
      _control = control;
      _hasTorch = torch;
    });
  }

  void _found() {
    if (!mounted) return;
    final l10n = AppLocalizations.of(context);
    unawaited(HapticFeedback.mediumImpact());
    final kind = _ward.scanKind;
    if (kind == OtpWardScanKind.none) {
      unawaited(_control?.resume());
      return;
    }
    if (!otpScanAccepts(widget.purpose, kind)) {
      // 这里要的不是这一种：清掉，提示一下，接着扫
      _ward.scanClear();
      _show(switch (widget.purpose) {
        OtpScanPurpose.import => l10n.otpImportErrorScan,
        OtpScanPurpose.seed => l10n.otpSeedNotLink,
        _ => l10n.otpSendBadCode,
      }, resume: true);
      return;
    }
    // 交给下一页（或者导入页），离开时不清掉扫到的
    _handedOff = true;
    otpAfterScan(context, ref, kind, replace: true, camera: true, purpose: widget.purpose);
  }

  void _rejected(int status) {
    if (!mounted) return;
    final l10n = AppLocalizations.of(context);
    _show(status == _errOtpauth ? l10n.otpLinkUnsupported : l10n.otpScanUnknown);
  }

  void _show(String notice, {bool resume = false}) {
    _noticeTimer?.cancel();
    setState(() => _notice = notice);
    _noticeTimer = Timer(const Duration(seconds: 3), () {
      if (!mounted) return;
      setState(() => _notice = null);
      if (resume) unawaited(_control?.resume());
    });
  }

  Future<void> _toggleTorch() async {
    final on = !_torch;
    setState(() => _torch = on);
    await _control?.torch(on);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return OtpUnlockedScope(
      child: AnnotatedRegion<SystemUiOverlayStyle>(
        value: SystemUiOverlayStyle.light,
        child: CupertinoTheme(
          data: CupertinoTheme.of(context).copyWith(brightness: Brightness.dark),
          child: CupertinoPageScaffold(
            backgroundColor: CupertinoColors.black,
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (_camera == _Camera.granted) ...[
                  KeyedSubtree(key: const Key('otp-scan-camera'), child: _platform.scannerView(_events)),
                  if (_control != null)
                    _Viewfinder(
                      text:
                          _notice ??
                          switch (widget.purpose) {
                            OtpScanPurpose.add => l10n.otpScanHint,
                            OtpScanPurpose.import => l10n.otpScanImportTitle,
                            OtpScanPurpose.transfer => l10n.otpScanTransferTitle,
                            OtpScanPurpose.seed => l10n.otpScanSeedTitle,
                          },
                      warning: _notice != null,
                    ),
                ] else if (_camera != _Camera.asking)
                  _CameraProblem(camera: _camera, onAllow: _ask, onSettings: _openSettings),
                _TopBar(
                  onClose: () => context.pop(),
                  torch: _hasTorch && _control != null ? _torch : null,
                  onTorch: _toggleTorch,
                ),
                Align(
                  alignment: Alignment.bottomCenter,
                  child: SafeArea(
                    minimum: const EdgeInsets.only(bottom: 24),
                    child: CupertinoButton(
                      key: const Key('otp-scan-image'),
                      onPressed: () => otpFromImage(context, ref, replace: true, purpose: widget.purpose),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(LucideIcons.image, size: 20, color: CupertinoColors.white),
                          const SizedBox(width: 8),
                          Text(l10n.otpAddImage, style: const TextStyle(color: CupertinoColors.white)),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// 取景框：框外压暗，框的四角画白色的角线；框下面一行提示
class _Viewfinder extends StatelessWidget {
  const _Viewfinder({required this.text, required this.warning});

  final String text;
  final bool warning;

  static Rect window(Size size) {
    final side = (size.width - 96).clamp(160.0, 280.0);
    return Rect.fromCenter(center: Offset(size.width / 2, size.height * 0.42), width: side, height: side);
  }

  @override
  Widget build(BuildContext context) => IgnorePointer(
    child: LayoutBuilder(
      builder: (context, constraints) {
        final rect = window(constraints.biggest);
        return Stack(
          children: [
            Positioned.fill(child: CustomPaint(painter: _ViewfinderPainter(rect))),
            Positioned(
              left: 32,
              right: 32,
              top: rect.bottom + 28,
              child: Semantics(
                liveRegion: true,
                child: Text(
                  text,
                  key: const Key('otp-scan-hint'),
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: warning ? const Color(0xFFFFD60A) : CupertinoColors.white,
                    fontSize: 15,
                    height: 1.4,
                  ),
                ),
              ),
            ),
          ],
        );
      },
    ),
  );
}

class _ViewfinderPainter extends CustomPainter {
  _ViewfinderPainter(this.rect);

  final Rect rect;

  @override
  void paint(Canvas canvas, Size size) {
    final window = RRect.fromRectAndRadius(rect, const Radius.circular(20));
    final shade = Path()
      ..fillType = PathFillType.evenOdd
      ..addRect(Offset.zero & size)
      ..addRRect(window);
    canvas.drawPath(shade, Paint()..color = const Color(0x8C000000));
    // 四个角：沿圆角画一段弧，两边各伸出一截
    const arm = 28.0;
    const r = 20.0;
    final pen = Paint()
      ..color = CupertinoColors.white
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4
      ..strokeCap = StrokeCap.round;
    final corners = Path()
      // 左上
      ..moveTo(rect.left, rect.top + r + arm)
      ..lineTo(rect.left, rect.top + r)
      ..arcToPoint(Offset(rect.left + r, rect.top), radius: const Radius.circular(r))
      ..lineTo(rect.left + r + arm, rect.top)
      // 右上
      ..moveTo(rect.right - r - arm, rect.top)
      ..lineTo(rect.right - r, rect.top)
      ..arcToPoint(Offset(rect.right, rect.top + r), radius: const Radius.circular(r))
      ..lineTo(rect.right, rect.top + r + arm)
      // 右下
      ..moveTo(rect.right, rect.bottom - r - arm)
      ..lineTo(rect.right, rect.bottom - r)
      ..arcToPoint(Offset(rect.right - r, rect.bottom), radius: const Radius.circular(r))
      ..lineTo(rect.right - r - arm, rect.bottom)
      // 左下
      ..moveTo(rect.left + r + arm, rect.bottom)
      ..lineTo(rect.left + r, rect.bottom)
      ..arcToPoint(Offset(rect.left, rect.bottom - r), radius: const Radius.circular(r))
      ..lineTo(rect.left, rect.bottom - r - arm);
    canvas.drawPath(corners, pen);
  }

  @override
  bool shouldRepaint(_ViewfinderPainter oldDelegate) => oldDelegate.rect != rect;
}

/// 左上角关闭；右上角手电筒（[torch] 为 null 时没有）
class _TopBar extends StatelessWidget {
  const _TopBar({required this.onClose, required this.torch, required this.onTorch});

  final VoidCallback onClose;
  final bool? torch;
  final VoidCallback onTorch;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final torch = this.torch;
    return Align(
      alignment: Alignment.topCenter,
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(
            children: [
              _RoundButton(
                key: const Key('otp-scan-close'),
                icon: LucideIcons.x,
                label: l10n.otpScanClose,
                onPressed: onClose,
              ),
              const Spacer(),
              if (torch != null)
                _RoundButton(
                  key: const Key('otp-scan-torch'),
                  icon: torch ? LucideIcons.flashlightOff : LucideIcons.flashlight,
                  label: torch ? l10n.otpScanTorchOff : l10n.otpScanTorchOn,
                  selected: torch,
                  onPressed: onTorch,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _RoundButton extends StatelessWidget {
  const _RoundButton({
    super.key,
    required this.icon,
    required this.label,
    required this.onPressed,
    this.selected = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onPressed;
  final bool selected;

  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: label,
    excludeSemantics: true,
    child: CupertinoButton(
      padding: EdgeInsets.zero,
      minimumSize: const Size(44, 44),
      onPressed: onPressed,
      child: Container(
        width: 44,
        height: 44,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: selected ? CupertinoColors.white : const Color(0x66000000),
        ),
        child: Icon(icon, size: 22, color: selected ? CupertinoColors.black : CupertinoColors.white),
      ),
    ),
  );
}

/// 没有权限、打不开相机：说明和按钮
class _CameraProblem extends StatelessWidget {
  const _CameraProblem({required this.camera, required this.onAllow, required this.onSettings});

  final _Camera camera;
  final VoidCallback onAllow;
  final VoidCallback onSettings;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final (text, button, action) = switch (camera) {
      _Camera.denied => (l10n.otpCameraDenied, l10n.otpCameraAllow, onAllow),
      _Camera.blocked => (l10n.otpCameraBlocked, l10n.otpCameraSettings, onSettings),
      _ => (l10n.otpCameraFailed, null, null),
    };
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 40),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(LucideIcons.cameraOff, size: 48, color: CupertinoColors.systemGrey),
            const SizedBox(height: 20),
            Text(
              text,
              key: const Key('otp-scan-problem'),
              textAlign: TextAlign.center,
              style: const TextStyle(color: CupertinoColors.white, fontSize: 15, height: 1.5),
            ),
            if (button != null && action != null) ...[
              const SizedBox(height: 24),
              CupertinoButton.filled(key: const Key('otp-scan-allow'), onPressed: action, child: Text(button)),
            ],
          ],
        ),
      ),
    );
  }
}
