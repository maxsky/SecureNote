// App 自己的版本，以及和服务端的版本号比较（docs/10-api.md 第 1.1 节：低于 min_client_version 就不能用）。

/// 和 pubspec.yaml 的 version（去掉 + 后面的构建号）一致，test/instance_store_test.dart 核对。
const appVersion = '1.1.1';

/// 官网的下载一节（M12 阶段 7）。设置 · 关于里链到这里，用浏览器打开；App 里的检查更新另走用户的实例（D57）
const downloadPageZh = 'https://securenote.maxsky.cc/zh/#download';
const downloadPageEn = 'https://securenote.maxsky.cc/#download';

/// 官网的帮助。设置 · 关于里链到这里
const helpPageZh = 'https://securenote.maxsky.cc/zh/help/';
const helpPageEn = 'https://securenote.maxsky.cc/help/';

/// 官网的帮助：Access 服务令牌怎么获取。连接页的「高级」里链到这里
const accessHelpZh = 'https://securenote.maxsky.cc/zh/help/access/';
const accessHelpEn = 'https://securenote.maxsky.cc/help/access/';

/// App 要求的最低服务端版本（docs/10-api.md 第 1.1 节）：比它旧的实例不登录、不同步，提示先更新实例。
/// rc.1 的登录返回里没有后来加的必填字段，App 连它会出错（D44）。M12 开发期间是 1.0.0-rc.2，1.0 起是 1.0.0。
/// 只在 App 真的用到了新版本服务端才有的东西时才提高（test/instance_store_test.dart 核对它不高于当前服务端的版本）
const minServerVersion = '1.0.0';

/// 比较两个语义化版本号：a < b 返回负数，相等返回 0，a > b 返回正数。
/// 只比 主.次.修订 和预发布标记（1.0.0-rc.1 < 1.0.0），构建号（+ 后面）不管。认不出的部分当作 0。
int compareVersions(String a, String b) {
  final (coreA, preA) = _split(a);
  final (coreB, preB) = _split(b);
  for (var i = 0; i < 3; i++) {
    final diff = coreA[i].compareTo(coreB[i]);
    if (diff != 0) return diff;
  }
  if (preA == null || preB == null) {
    // 有预发布标记的排在正式版前面
    if (preA == preB) return 0;
    return preA == null ? 1 : -1;
  }
  final partsA = preA.split('.');
  final partsB = preB.split('.');
  for (var i = 0; i < partsA.length && i < partsB.length; i++) {
    final numA = int.tryParse(partsA[i]);
    final numB = int.tryParse(partsB[i]);
    final diff = numA != null && numB != null
        ? numA.compareTo(numB)
        : numA != null
        ? -1
        : numB != null
        ? 1
        : partsA[i].compareTo(partsB[i]);
    if (diff != 0) return diff;
  }
  return partsA.length.compareTo(partsB.length);
}

(List<int>, String?) _split(String version) {
  final withoutBuild = version.trim().split('+').first;
  final dash = withoutBuild.indexOf('-');
  final core = dash == -1 ? withoutBuild : withoutBuild.substring(0, dash);
  final pre = dash == -1 ? null : withoutBuild.substring(dash + 1);
  final numbers = core.split('.').map((part) => int.tryParse(part) ?? 0).toList();
  while (numbers.length < 3) {
    numbers.add(0);
  }
  return (numbers.take(3).toList(), pre);
}
