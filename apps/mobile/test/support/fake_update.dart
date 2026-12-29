// 更新 App 的平台那一侧的假实现：记下交代过的下载，测试里用 report 报告进度。
import 'package:securenote/core/platform/update_platform.dart';

class FakeUpdatePlatform implements UpdatePlatform {
  int sdkInt = 36;
  final started = <UpdateDownloadRequest>[];
  int cancels = 0;
  int installs = 0;

  /// 打开 App 时已经是这样（下载着的时候界面重建过）
  UpdateProgress current = const UpdateProgress();
  void Function(UpdateProgress progress)? _onChanged;

  void report(UpdateProgress progress) => _onChanged!(current = progress);

  @override
  Future<int> sdk() async => sdkInt;

  @override
  Future<UpdateProgress> attach(void Function(UpdateProgress progress) onChanged) async {
    _onChanged = onChanged;
    return current;
  }

  @override
  Future<void> start(UpdateDownloadRequest request) async => started.add(request);

  @override
  Future<void> cancel() async => cancels++;

  @override
  Future<void> install() async => installs++;
}
