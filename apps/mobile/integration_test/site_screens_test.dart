// 官网（apps/site）上的 App 截图：首页、阅读（深色）、编辑（键盘上方的工具栏）、笔记里的视频（深色）、左滑、断网时插入的图片（深色）、
// 验证码器的列表（显示着一条）和「+」菜单（深色）。
// 界面语言和示例数据按 SN_LANG（zh-CN 或 en）：「Web」先把实例的语言偏好设成它，再建这种语言的文件夹和笔记，
// App 登录后跟着实例的语言。示例数据和官网的 Web 截图（apps/site/scripts/web-shots.mjs）是同一套，像真的在用，不带真实的人名、地址。
// 平时用 tool/site_shots.py 跑（起全新的带附件的实例、转发端口、状态栏换成演示模式、两种语言各跑一遍、转成 WebP 放进官网）：
//   uv run --no-project python3.13 tool/site_shots.py
// 单独跑时要经 tool/screens.py（截图、断网、深浅色、推视频样例），实例带 --attachments、每次全新：
//   uv run --no-project python3.13 tool/screens.py --port 8795 --out build/screens/site-en -- \
//     flutter test integration_test/site_screens_test.dart -d emulator-5554 \
//     --dart-define=SN_BASE_URL=http://localhost:8795 --dart-define=SN_LANG=en
// 深浅色由测试打印 `SNNIGHT yes|no`、tool/screens.py 用 adb 切换系统的深色模式（App 跟随系统）；`SNKEY KEYCODE_ENTER` 在编辑器里按回车。
// 验证码器要真的启用：模拟器要设了锁屏密码、录了 1 号手指（docs/17-testing.md 的 securenote-m9），包根密钥时打印 `SNFINGER` 按手指；
// 图标包由本机的实例从上游整包取来（要能上网）。验证码器的页面一律开截屏保护（FLAG_SECURE），设备里截的是黑的：
// 这条测试把 windowPlatformProvider 换成不开保护的（[_ShotWindow]），只在这里换，正式的 App 不受影响。
// 验证码器的账号是常见网站配假账号（[otpAccounts]），种子是随手写的 Base32，不是真的。
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:path_provider/path_provider.dart';
import 'package:otpward/otpward.dart';
import 'package:securenote/core/editor/editor_runtime.dart';
import 'package:securenote/core/platform/attachment_platform.dart';
import 'package:securenote/core/platform/window_guard.dart';
import 'package:securenote/domain/attachments/attachments.dart';
import 'package:securenote/domain/editor/editor_providers.dart';
import 'package:securenote/domain/otp/icons/otp_icons.dart';
import 'package:securenote/domain/otp/otp_items.dart';
import 'package:securenote/domain/otp/otp_ward.dart';
import 'package:securenote/domain/sync/sync_controller.dart';
import 'package:securenote/features/library/library_page.dart';
import 'package:securenote/main.dart' as app;
import 'package:sn_api/sn_api.dart';
import 'package:sn_crypto/sn_crypto.dart' as sc;
import 'package:sn_store/sn_store.dart';

import 'support/host_samples.dart';

const baseUrl = String.fromEnvironment('SN_BASE_URL');
const lang = String.fromEnvironment('SN_LANG', defaultValue: 'zh-CN');

/// 和 tool/test-instance.ts 的 TEST_PASSWORD 一致
const password = 'correct horse battery staple 中文口令';

/// 一种语言的示例数据
class Sample {
  const Sample({
    required this.work,
    required this.life,
    required this.reading,
    required this.meeting,
    required this.heading,
    required this.lead,
    required this.bullets,
    required this.quote,
    required this.formula,
    required this.recording,
    required this.chartName,
    required this.minutesName,
    required this.videoName,
    required this.whiteboardName,
    required this.notes,
    required this.otpWork,
    required this.otpPersonal,
  });

  final String work;
  final String life;
  final String reading;

  /// 带附件的那篇（富文本）：标题
  final String meeting;
  final String heading;

  /// 正文第一段：[普通, 加粗, 普通, 高亮, 普通]
  final List<String> lead;
  final List<String> bullets;
  final String quote;

  /// 公式那一段：[前面的文字, 行内代码前的文字, 行内代码, 末尾]
  final List<String> formula;
  final String recording;
  final String chartName;
  final String minutesName;
  final String videoName;
  final String whiteboardName;

  /// 其余的笔记：(文件夹, 标题, 正文, 格式, 置顶)，文件夹是 work / life / reading / null。按建的先后，最后建的在列表最上面。
  /// 富文本的正文按空行分段，`## ` 开头的是二级标题
  final List<(String?, String, String, String, bool)> notes;

  /// 验证码器的两个分组
  final String otpWork;
  final String otpPersonal;
}

/// 验证码器的示例账号：(发行方, 账号, 种子, 分组, 置顶)，分组是 work / personal。常见网站配假账号，种子是随手写的 Base32
const otpAccounts = [
  ('GitHub', 'dev@example.com', 'GEZDGNBVGY3TQOJA', 'work', true),
  ('Microsoft', 'dev@example.com', 'GEZDGNBVGY3TQOJB', 'work', false),
  ('Dropbox', 'team@example.com', 'GEZDGNBVGY3TQOJC', 'work', false),
  ('Slack', 'dev@example.com', 'GEZDGNBVGY3TQOJD', 'work', false),
  ('Steam', 'player_one', 'GEZDGNBVGY3TQOJE', 'personal', false),
  ('Discord', 'night_owl', 'GEZDGNBVGY3TQOJF', 'personal', false),
  ('Amazon', 'me@example.com', 'GEZDGNBVGY3TQOJG', 'personal', false),
];

/// 截图专用的窗口：不开截屏保护（验证码器的页面在设备里截出来才不是黑的），其余照常交给平台
class _ShotWindow implements WindowPlatform {
  _ShotWindow(this._inner);

  final WindowPlatform _inner;

  @override
  Future<void> setSecure(bool secure) async {}

  @override
  Future<bool> setRecentsScreenshotEnabled(bool enabled) => _inner.setRecentsScreenshotEnabled(enabled);

  @override
  Stream<void> get screenCaptured => _inner.screenCaptured;

  @override
  Stream<void> get screenOff => _inner.screenOff;

  @override
  Stream<void> get screenOn => _inner.screenOn;

  @override
  Stream<void> get userPresent => _inner.userPresent;

  @override
  Future<void> flush() => _inner.flush();

  @override
  Future<void> setKeepScreenOn(bool on) => _inner.setKeepScreenOn(on);
}

const samples = {
  'zh-CN': Sample(
    work: '工作',
    life: '生活',
    reading: '读书笔记',
    meeting: '产品周会 12-01',
    heading: '本周进展',
    lead: ['新版官网', '已经上线', '，下周开始做', '移动端适配', '。'],
    bullets: ['首页改版', '注册流程简化', '帮助文档整理'],
    quote: '先把核心流程做顺，再考虑锦上添花的功能。',
    formula: ['目标转化率 ', '，上线命令 ', 'yarn deploy', '。'],
    recording: '会议录像：',
    chartName: '本月转化率.png',
    minutesName: '会议纪要.pdf',
    videoName: '会议录像.mp4',
    whiteboardName: '白板.png',
    notes: [
      ('work', '季度复盘要点', '## 做得好的\n\n- 新版同步按时上线\n- 部署文档写完了\n\n## 要改进的\n\n- 测试覆盖还不够', 'markdown', false),
      ('reading', '《深度工作》摘录', '专注是一种能力，需要刻意练习。', 'rich', false),
      (null, '购物清单', '牛奶、鸡蛋、全麦面包、咖啡豆', 'rich', false),
      ('work', '发布流程', '每次发布的流程、排期和检查项。', 'markdown', false),
      ('work', '新人入职指南', '## 第一天\n\n上午九点到前台报到，领工牌和门禁卡。导师会带你熟悉办公区，中午和团队一起吃饭。', 'rich', false),
      ('life', '周末徒步计划', '从北门上山，经过观景台到山顶，下山走东门，全程约 3 小时。', 'rich', true),
    ],
    otpWork: '工作',
    otpPersonal: '个人',
  ),
  'en': Sample(
    work: 'Work',
    life: 'Personal',
    reading: 'Reading',
    meeting: 'Product sync, Dec 1',
    heading: 'This week',
    lead: ['The new website ', 'is live', '; next week we start on the ', 'mobile layout', '.'],
    bullets: ['Home page redesign', 'Simpler sign-up', 'Help center cleanup'],
    quote: 'Get the core flow right first, then add the extras.',
    formula: ['Target conversion ', ', ship with ', 'yarn deploy', '.'],
    recording: 'Meeting recording:',
    chartName: 'conversion.png',
    minutesName: 'meeting-minutes.pdf',
    videoName: 'meeting-recording.mp4',
    whiteboardName: 'whiteboard.png',
    notes: [
      (
        'work',
        'Quarterly review',
        '## What went well\n\n- New sync shipped on time\n- Deployment guide finished\n\n## To improve\n\n- Test coverage is still thin',
        'markdown',
        false,
      ),
      ('reading', 'Deep Work: highlights', 'Focus is a skill that takes deliberate practice.', 'rich', false),
      (null, 'Shopping list', 'Milk, eggs, whole-wheat bread, coffee beans', 'rich', false),
      (
        'work',
        'Release process',
        'How each release goes: the flow, the schedule and the checklist.',
        'markdown',
        false,
      ),
      (
        'work',
        'Onboarding guide',
        '## Day one\n\nCheck in at reception at 9 to pick up your badge. Your mentor will show you around, and the team has lunch together.',
        'rich',
        false,
      ),
      (
        'life',
        'Weekend hike',
        'Up from the north gate, past the lookout to the summit, down via the east gate. About 3 hours.',
        'rich',
        true,
      ),
    ],
    otpWork: 'Work',
    otpPersonal: 'Personal',
  ),
};

Future<void> pumpUntil(WidgetTester tester, bool Function() done, {int seconds = 90}) async {
  final deadline = DateTime.now().add(Duration(seconds: seconds));
  while (DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 200));
    if (done()) return;
  }
  fail('timed out');
}

/// 等一会儿，期间照常刷新界面（WebView 换主题、图片解码这类不经过 Flutter 的事情）
Future<void> settle(WidgetTester tester, [Duration duration = const Duration(seconds: 1)]) async {
  final until = DateTime.now().add(duration);
  while (DateTime.now().isBefore(until)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  // ignore: avoid_print
  print('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

Future<void> tap(WidgetTester tester, Finder finder) async {
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

/// 切换系统的深色模式（tool/screens.py 用 adb），等 App 收到
Future<void> night(WidgetTester tester, {required bool on}) async {
  // ignore: avoid_print
  print('SNNIGHT ${on ? 'yes' : 'no'}');
  final want = on ? ui.Brightness.dark : ui.Brightness.light;
  await pumpUntil(tester, () => tester.binding.platformDispatcher.platformBrightness == want, seconds: 20);
  // 编辑页的 WebView 换主题（桥发过去的 init）
  await settle(tester, const Duration(seconds: 2));
}

/// 一张柱状图（像从报表里截的）：浅色底、网格线、六根柱子和一条折线，没有文字
Future<Uint8List> chartPng(int width, int height) async {
  final recorder = ui.PictureRecorder();
  final canvas = ui.Canvas(recorder);
  final w = width.toDouble();
  final h = height.toDouble();
  canvas.drawRect(ui.Rect.fromLTWH(0, 0, w, h), ui.Paint()..color = const ui.Color(0xFFF7F8FA));
  final left = w * 0.08;
  final right = w * 0.95;
  final top = h * 0.1;
  final bottom = h * 0.86;
  final grid = ui.Paint()
    ..color = const ui.Color(0xFFDDE1E6)
    ..strokeWidth = 2;
  for (var i = 0; i <= 4; i++) {
    final y = top + (bottom - top) * i / 4;
    canvas.drawLine(ui.Offset(left, y), ui.Offset(right, y), grid);
  }
  const values = [0.42, 0.55, 0.48, 0.66, 0.74, 0.88];
  final slot = (right - left) / values.length;
  final bar = ui.Paint()..color = const ui.Color(0xFF2F6FED);
  final points = <ui.Offset>[];
  for (var i = 0; i < values.length; i++) {
    final x = left + slot * i + slot * 0.2;
    final y = bottom - (bottom - top) * values[i];
    canvas.drawRRect(
      ui.RRect.fromRectAndCorners(
        ui.Rect.fromLTRB(x, y, x + slot * 0.6, bottom),
        topLeft: const ui.Radius.circular(8),
        topRight: const ui.Radius.circular(8),
      ),
      bar,
    );
    points.add(ui.Offset(x + slot * 0.3, bottom - (bottom - top) * (values[i] * 0.7 + 0.2)));
  }
  final line = ui.Paint()
    ..color = const ui.Color(0xFFF5A623)
    ..strokeWidth = 6
    ..style = ui.PaintingStyle.stroke;
  canvas.drawPath(ui.Path()..addPolygon(points, false), line);
  for (final point in points) {
    canvas.drawCircle(point, 10, ui.Paint()..color = const ui.Color(0xFFF5A623));
    canvas.drawCircle(point, 5, ui.Paint()..color = const ui.Color(0xFFFFFFFF));
  }
  return _png(recorder, width, height);
}

/// 一张白板的照片（像随手拍的流程草图）：白底上三个框，箭头连起来，没有文字
Future<Uint8List> whiteboardPng(int width, int height) async {
  final recorder = ui.PictureRecorder();
  final canvas = ui.Canvas(recorder);
  final w = width.toDouble();
  final h = height.toDouble();
  canvas.drawRect(ui.Rect.fromLTWH(0, 0, w, h), ui.Paint()..color = const ui.Color(0xFFFDFDFB));
  ui.Paint pen(int color) => ui.Paint()
    ..color = ui.Color(color)
    ..strokeWidth = 7
    ..style = ui.PaintingStyle.stroke
    ..strokeCap = ui.StrokeCap.round;
  final boxes = [
    (ui.Rect.fromLTWH(w * 0.06, h * 0.36, w * 0.24, h * 0.26), 0xFF2F6FED),
    (ui.Rect.fromLTWH(w * 0.38, h * 0.14, w * 0.24, h * 0.26), 0xFF2EBD6B),
    (ui.Rect.fromLTWH(w * 0.38, h * 0.6, w * 0.24, h * 0.26), 0xFFE5484D),
    (ui.Rect.fromLTWH(w * 0.7, h * 0.36, w * 0.24, h * 0.26), 0xFF2F6FED),
  ];
  for (final (rect, color) in boxes) {
    canvas.drawRRect(ui.RRect.fromRectAndRadius(rect, const ui.Radius.circular(18)), pen(color));
    // 框里几道「字」
    for (var i = 0; i < 2; i++) {
      final y = rect.top + rect.height * (0.38 + i * 0.26);
      canvas.drawLine(
        ui.Offset(rect.left + rect.width * 0.18, y),
        ui.Offset(rect.right - rect.width * (0.18 + i * 0.2), y),
        pen(0xFF6B7280)..strokeWidth = 5,
      );
    }
  }
  void arrow(ui.Offset from, ui.Offset to) {
    final paint = pen(0xFF374151);
    canvas.drawLine(from, to, paint);
    final direction = (to - from) / (to - from).distance;
    final normal = ui.Offset(-direction.dy, direction.dx);
    canvas.drawLine(to, to - direction * 22 + normal * 14, paint);
    canvas.drawLine(to, to - direction * 22 - normal * 14, paint);
  }

  arrow(ui.Offset(w * 0.3, h * 0.44), ui.Offset(w * 0.37, h * 0.3));
  arrow(ui.Offset(w * 0.3, h * 0.54), ui.Offset(w * 0.37, h * 0.7));
  arrow(ui.Offset(w * 0.63, h * 0.3), ui.Offset(w * 0.69, h * 0.44));
  arrow(ui.Offset(w * 0.63, h * 0.7), ui.Offset(w * 0.69, h * 0.54));
  return _png(recorder, width, height);
}

Future<Uint8List> _png(ui.PictureRecorder recorder, int width, int height) async {
  final image = await recorder.endRecording().toImage(width, height);
  final data = await image.toByteData(format: ui.ImageByteFormat.png);
  return data!.buffer.asUint8List();
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('官网的 App 截图', (tester) async {
    expect(baseUrl, isNotEmpty, reason: 'pass --dart-define=SN_BASE_URL=...');
    final s = samples[lang];
    expect(s, isNotNull, reason: 'SN_LANG must be zh-CN or en');
    final sample = s!;

    // 「Web」：登录，把实例的语言设好，建文件夹和笔记
    final web = ApiClient(baseUrl: baseUrl);
    final params = await web.call((api) => api.auth.getAuthParams());
    final crypto = await sc.SnCrypto.init();
    final auth = await crypto.deriveLoginAuth(password, params.salt, sc.KdfParams.fromJson(params.kdf.toJson()));
    web.token = (await web.call(
      (api) => api.auth.login(
        body: LoginRequest(loginAuth: auth, deviceName: 'site screenshots (web)', client: ClientKind.app),
      ),
    )).token;
    await web.call(
      (api) =>
          api.instance.updatePreferences(body: PreferencesPatch(language: lang == 'en' ? Language.en : Language.zhCn)),
    );
    var n = 0;
    Future<void> push(String type, String id, Map<String, Object?> fields) async {
      final result = await web.pushMutations(SyncScope.normal, [
        {'mutation_id': 'site-${DateTime.now().microsecondsSinceEpoch}-${n++}', 'type': type, 'id': id, ...fields},
      ]);
      expect(result.results.single.status, MutationStatus.ok);
    }

    final meta = await web.call((api) => api.instance.getMeta());
    expect(
      meta.capabilities.contains(Capability.attachments),
      isTrue,
      reason: 'start the instance with --attachments: the screenshots show an image, a file and a video',
    );
    Future<String> webUpload(
      List<int> bytes, {
      required String kind,
      required String mime,
      required String name,
      MediaInfo? info,
      File? thumb,
    }) async {
      final id = uuidv7();
      final thumbSize = thumb?.lengthSync() ?? 0;
      await web.call(
        (api) => api.attachments.initAttachmentUpload(
          body: AttachmentInit(
            id: id,
            scope: SyncScope.normal,
            kind: AttachmentKind.fromJson(kind),
            size: bytes.length,
            name: name,
            mime: mime,
            thumbSize: thumbSize,
            width: info?.width,
            height: info?.height,
            durationMs: info?.durationMs,
          ),
        ),
      );
      final file = File('${(await getTemporaryDirectory()).path}/$id')..writeAsBytesSync(bytes);
      await web.putFile('/api/v1/attachments/$id/body', file, length: bytes.length);
      if (thumb != null) {
        await web.putFile('/api/v1/attachments/$id/thumb', thumb, length: thumbSize, contentType: 'image/jpeg');
      }
      await web.call((api) => api.attachments.completeAttachmentUpload(id: id));
      return id;
    }

    final pdf = utf8.encode('%PDF-1.4\n% minutes\n' * 900);
    final chart = await webUpload(await chartPng(1200, 640), kind: 'image', mime: 'image/png', name: sample.chartName);
    final minutes = await webUpload(pdf, kind: 'file', mime: 'application/pdf', name: sample.minutesName);
    // 录像是电脑上用 ffmpeg 生成的（tool/samples.py），缩略图用 App 的平台通道取（和 Web 一样是第一帧）
    final clip = await hostSample('meeting.mp4');
    final poster = File('${clip.path}.thumb');
    final info = await DeviceAttachmentPlatform().inspect(clip.path, sample.videoName, thumb: true);
    if (info.thumbnail case final bytes?) await poster.writeAsBytes(bytes);
    final recording = await webUpload(
      await clip.readAsBytes(),
      kind: 'video',
      mime: 'video/mp4',
      name: sample.videoName,
      info: info,
      thumb: info.thumbnail != null ? poster : null,
    );

    final folders = {'work': uuidv7(), 'life': uuidv7(), 'reading': uuidv7()};
    await push('folder.put', folders['work']!, {'name': sample.work, 'sort_key': 'a1'});
    await push('folder.put', folders['life']!, {'name': sample.life, 'sort_key': 'a2'});
    await push('folder.put', folders['reading']!, {'name': sample.reading, 'sort_key': 'a3'});

    Map<String, Object?> t(String text, [List<String> marks = const []]) => {
      'type': 'text',
      'text': text,
      if (marks.isNotEmpty)
        'marks': [
          for (final mark in marks) {'type': mark},
        ],
    };
    Map<String, Object?> para(List<Object?> content) => {'type': 'paragraph', 'content': content};
    final meetingDoc = jsonEncode({
      'type': 'doc',
      'content': [
        {
          'type': 'heading',
          'attrs': {'level': 2},
          'content': [t(sample.heading)],
        },
        para([
          t(sample.lead[0]),
          t(sample.lead[1], ['bold']),
          t(sample.lead[2]),
          t(sample.lead[3], ['highlight']),
          t(sample.lead[4]),
        ]),
        {
          'type': 'bulletList',
          'content': [
            for (final item in sample.bullets)
              {
                'type': 'listItem',
                'content': [
                  para([t(item)]),
                ],
              },
          ],
        },
        {
          'type': 'image',
          'attrs': {'attachmentId': chart, 'alt': sample.chartName.replaceAll('.png', '')},
        },
        {
          'type': 'file',
          'attrs': {'attachmentId': minutes, 'name': sample.minutesName, 'size': pdf.length},
        },
        {
          'type': 'blockquote',
          'content': [
            para([
              t(sample.quote, ['italic']),
            ]),
          ],
        },
        para([
          t(sample.formula[0]),
          {
            'type': 'inlineMath',
            'attrs': {'latex': r'r \geq 5\%'},
          },
          t(sample.formula[1]),
          t(sample.formula[2], ['code']),
          t(sample.formula[3]),
        ]),
        {
          'type': 'codeBlock',
          'attrs': {'language': 'bash'},
          'content': [t('git tag v2.4.0\ngit push origin v2.4.0')],
        },
        para([t(sample.recording)]),
        {
          'type': 'video',
          'attrs': {'attachmentId': recording, 'title': sample.videoName.replaceAll('.mp4', '')},
        },
      ],
    });
    String excerptOf(String body) => body
        .replaceAll(RegExp(r'^#+ ', multiLine: true), '')
        .replaceAll(RegExp(r'^- ', multiLine: true), '')
        .replaceAll(RegExp(r'\n+'), ' ');

    Future<String> createNote(String? folder, String title, String body, String format, {bool pinned = false}) async {
      final id = uuidv7();
      await push('note.create', id, {
        'title': title,
        'folder_id': folder,
        'format': format,
        if (format == 'rich')
          'doc': jsonEncode({
            'type': 'doc',
            'content': [
              for (final block in body.split('\n\n'))
                if (block.startsWith('## '))
                  {
                    'type': 'heading',
                    'attrs': {'level': 2},
                    'content': [t(block.substring(3))],
                  }
                else
                  para([t(block)]),
            ],
          }),
        'markdown': body,
        'excerpt': excerptOf(body),
        'schema_version': format == 'rich' ? 3 : 0,
      });
      if (pinned) await push('note.put_meta', id, {'pinned': true});
      // 每篇的修改时间不同，列表的先后固定
      await Future<void>.delayed(const Duration(milliseconds: 30));
      return id;
    }

    for (final (folder, title, body, format, pinned) in sample.notes.take(sample.notes.length - 1)) {
      await createNote(folder == null ? null : folders[folder], title, body, format, pinned: pinned);
    }
    // 带附件的那篇放在「工作」里最新的位置
    final meetingId = uuidv7();
    await push('note.create', meetingId, {
      'title': sample.meeting,
      'folder_id': folders['work'],
      'format': 'rich',
      'doc': meetingDoc,
      'markdown': '',
      'excerpt': '${sample.heading} ${sample.lead.join()} ${sample.bullets.join(' ')}',
      'schema_version': 3,
      'attachment_ids': [chart, minutes, recording],
    });
    await Future<void>.delayed(const Duration(milliseconds: 30));
    final (hikeFolder, hikeTitle, hikeBody, hikeFormat, hikePinned) = sample.notes.last;
    await createNote(folders[hikeFolder], hikeTitle, hikeBody, hikeFormat, pinned: hikePinned);

    // App：连接、登录，等首页列出来（浅色）。窗口换成不开截屏保护的（验证码器那两张）
    await night(tester, on: false);
    await app.runSecureNote(
      overrides: [windowPlatformProvider.overrideWithValue(_ShotWindow(ChannelWindowPlatform()))],
    );
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('connect-address')), baseUrl);
    await tester.tap(find.byKey(const Key('connect-next')));
    await pumpUntil(tester, () => find.byKey(const Key('login-password')).evaluate().isNotEmpty);
    await tester.enterText(find.byKey(const Key('login-password')), password);
    await tester.tap(find.byKey(const Key('login-submit')));
    await pumpUntil(
      tester,
      () => find.text(sample.work).evaluate().isNotEmpty && find.text(sample.reading).evaluate().isNotEmpty,
    );
    await settle(tester, const Duration(seconds: 2));
    await shot(tester, 'app-home');

    final container = ProviderScope.containerOf(tester.element(find.byType(LibraryPage).first));
    // 编辑页的 WebView 要建好：这几张都在笔记页里
    await pumpUntil(tester, () => container.read(editorEngineProvider) is! EditorWarming);
    final engine = container.read(editorEngineProvider);
    expect(engine, isA<EditorReady>(), reason: 'the editor WebView is not available on this device');
    final runtime = (engine as EditorReady).runtime as WebEditorRuntime;
    Future<void> waitFor(String selector) async {
      final deadline = DateTime.now().add(const Duration(seconds: 20));
      while (DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 200));
        final found = await runtime.controller.runJavaScriptReturningResult(
          'document.querySelector(${jsonEncode(selector)}) !== null',
        );
        if (found == true) return;
      }
      fail('timed out waiting for $selector');
    }

    Future<void> imagesLoaded() async {
      final deadline = DateTime.now().add(const Duration(seconds: 20));
      while (DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 200));
        final pending = await runtime.controller.runJavaScriptReturningResult(
          "[...document.querySelectorAll('img')].filter(i => !i.complete || i.naturalWidth === 0).length",
        );
        if ('$pending' == '0') return;
      }
    }

    // 阅读（深色）：「工作」里带附件的那篇
    await tap(tester, find.text(sample.work));
    await tap(tester, find.text(sample.meeting));
    await waitFor('.sn-host.is-viewer .katex');
    await night(tester, on: true);
    await imagesLoaded();
    await settle(tester);
    await shot(tester, 'app-note');
    // 滚到底：「Web」传的录像，封面是它的缩略图
    Future<void> scrollViewer(String to) =>
        runtime.controller.runJavaScript("document.querySelector('.sn-host.is-viewer').scrollTop = $to");
    await scrollViewer('1e6');
    await waitFor('.sn-host.is-viewer video[poster]');
    await settle(tester, const Duration(seconds: 2));
    await shot(tester, 'app-video');
    await scrollViewer('0');

    // 编辑（浅色）：点正文弹出键盘，工具栏贴在键盘上方
    await night(tester, on: false);
    await tap(tester, find.byKey(const Key('note-edit')));
    await waitFor('.ProseMirror[contenteditable="true"]');
    await settle(tester);
    // 点在最后一个列表项的文字末尾：光标下面的拖动柄落在列表和图片之间的空白里，不挡字（对象经 WebView 传回来是 JSON 文本）
    final caret = await runtime.controller.runJavaScriptReturningResult('''(() => {
      const range = document.createRange();
      range.selectNodeContents([...document.querySelectorAll('.ProseMirror li p')].pop());
      const rects = range.getClientRects();
      const last = rects[rects.length - 1];
      return { x: last.right + 4, y: last.top + last.height / 2 };
    })()''');
    final at = jsonDecode('$caret') as Map<String, Object?>;
    await tester.tapAt(
      tester.getTopLeft(find.byKey(const Key('note-webview'))) +
          Offset((at['x'] as num).toDouble(), (at['y'] as num).toDouble()),
    );
    await pumpUntil(tester, () => tester.view.viewInsets.bottom > 0);
    await settle(tester, const Duration(seconds: 2));
    await shot(tester, 'app-edit');

    // 断网时插入一张图（深色）：马上显示，顶上说等着上传（和选好文件之后走的是同一条路）
    await night(tester, on: true);
    // 回车两下，光标到列表后面的空段落：图片插在列表之后，不缩进在列表项里
    for (var i = 0; i < 2; i++) {
      // ignore: avoid_print
      print('SNKEY KEYCODE_ENTER');
      await settle(tester, const Duration(milliseconds: 800));
    }
    // ignore: avoid_print
    print('SNNET offline');
    await Future<void>.delayed(const Duration(seconds: 2));
    final picked = File('${(await getTemporaryDirectory()).path}/whiteboard.png')
      ..writeAsBytesSync(await whiteboardPng(1200, 800));
    await runtime.request('beginUpload', {'token': 'site', 'name': sample.whiteboardName});
    final inserted = await container
        .read(uploadControllerProvider.notifier)
        .add(PickedFile(picked.path, sample.whiteboardName), noteId: meetingId);
    await runtime.request('finishUpload', {'token': 'site', 'attachment': inserted.toJson()});
    await container.read(syncControllerProvider.notifier).syncNow();
    final shown = DateTime.now().add(const Duration(seconds: 20));
    while (DateTime.now().isBefore(shown)) {
      await tester.pump(const Duration(milliseconds: 200));
      final count = await runtime.controller.runJavaScriptReturningResult(
        "[...document.querySelectorAll('.ProseMirror img')].filter(i => i.naturalWidth === 1200).length",
      );
      if ('$count' == '1') break;
    }
    // 收起键盘，露出底部的工具栏；滚回最上面
    await runtime.controller.runJavaScript('document.activeElement && document.activeElement.blur()');
    final hidden = DateTime.now().add(const Duration(seconds: 10));
    while (tester.view.viewInsets.bottom > 0 && DateTime.now().isBefore(hidden)) {
      await tester.pump(const Duration(milliseconds: 200));
    }
    await runtime.controller.runJavaScript(
      "for (const el of [document.scrollingElement, ...document.querySelectorAll('*')]) if (el && el.scrollTop > 0) el.scrollTop = 0;",
    );
    await settle(tester, const Duration(seconds: 2));
    await shot(tester, 'app-offline');
    // ignore: avoid_print
    print('SNNET online');
    await Future<void>.delayed(const Duration(seconds: 2));
    await container.read(syncControllerProvider.notifier).syncNow();
    final db = (await container.read(currentStoreProvider.future))!;
    final uploaded = DateTime.now().add(const Duration(seconds: 60));
    while ((await db.select(db.uploads).get()).isNotEmpty && DateTime.now().isBefore(uploaded)) {
      await tester.pump(const Duration(milliseconds: 300));
    }
    await tap(tester, find.byKey(const Key('note-done')));
    await tap(tester, find.byType(CupertinoNavigationBarBackButton).last);

    // 左滑（浅色）：「工作」里那篇露出置顶、移动、删除
    await night(tester, on: false);
    await tester.drag(find.text(sample.meeting), const Offset(-300, 0));
    await settle(tester);
    await shot(tester, 'app-swipe');
    await tester.tapAt(const Offset(40, 140));
    await tester.pumpAndSettle();

    // 验证码器（浅色）：启用（恢复密钥核对 3 组，包根密钥时按手指），加示例账号，等图标包下载好，显示置顶的那一条
    await tap(tester, find.byKey(const Key('tab-otp')));
    await pumpUntil(tester, () => find.byKey(const Key('otp-intro')).evaluate().isNotEmpty);
    await tap(tester, find.byKey(const Key('otp-enable')));
    await pumpUntil(tester, () => find.byKey(const Key('otp-recovery-key')).evaluate().isNotEmpty);
    final glyphs = container.read(otpWardProvider).recoveryGlyphs();
    final recovery = [for (var i = 0; i < RecoveryGlyphs.length; i++) RecoveryGlyphs.alphabet[glyphs[i]]];
    glyphs.dispose();
    await tap(tester, find.byKey(const Key('otp-enable-next')));
    for (var round = 0; round < 3; round++) {
      final label = find.byWidgetPredicate(
        (w) => w.key is ValueKey<String> && (w.key! as ValueKey<String>).value.startsWith('otp-confirm-group-'),
      );
      final group = int.parse((tester.widget(label).key! as ValueKey<String>).value.split('-').last);
      for (var i = 0; i < 5; i++) {
        await tap(tester, find.byKey(Key('otp-key-${recovery[group * 5 + i]}')));
      }
    }
    await pumpUntil(tester, () => find.byKey(const Key('otp-enable-finish')).evaluate().isNotEmpty);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('otp-enable-finish-submit')));
    // 系统的验证框盖上来时 App 不出帧：只用计时器等，不 pump
    Future<void> lifecycle(bool Function(AppLifecycleState? state) done, String what) async {
      final deadline = DateTime.now().add(const Duration(seconds: 60));
      while (DateTime.now().isBefore(deadline)) {
        await Future<void>.delayed(const Duration(milliseconds: 200));
        if (done(WidgetsBinding.instance.lifecycleState)) return;
      }
      fail('timed out waiting for $what');
    }

    await lifecycle((state) => state != AppLifecycleState.resumed, 'the fingerprint prompt');
    await Future<void>.delayed(const Duration(seconds: 1));
    // ignore: avoid_print
    print('SNFINGER');
    await lifecycle((state) => state == AppLifecycleState.resumed, 'the fingerprint');
    await pumpUntil(tester, () => find.byKey(const Key('otp-home')).evaluate().isNotEmpty, seconds: 30);
    final editor = container.read(otpEditorProvider);
    final groups = {
      'work': await editor.addGroup(sample.otpWork),
      'personal': await editor.addGroup(sample.otpPersonal),
    };
    String? pinnedId;
    for (final (issuer, account, seed, group, pinned) in otpAccounts) {
      for (final unit in seed.codeUnits) {
        OtpWardInput.push(unit);
      }
      final id = await editor.addFromInput(
        issuer: issuer,
        accountName: account,
        settings: const OtpWardSettings(),
        groupId: groups[group]!,
      );
      if (pinned) {
        await editor.update(id, const OtpEdit(pinned: true));
        pinnedId = id;
      }
    }
    await container.read(otpIconSyncProvider.notifier).refresh(force: true, wifiOnly: false);
    await pumpUntil(tester, () => container.read(otpIconsProvider).value?.packs.length == 2, seconds: 180);
    // 点一下才显示验证码：这里直接让置顶的那一条显示（点的话会复制、弹提示条）。等一个 30 秒周期刚开始再显示，
    // 拍的时候倒计时的圈还是满的、没变红
    while ((DateTime.now().millisecondsSinceEpoch ~/ 1000) % 30 > 2) {
      await tester.pump(const Duration(milliseconds: 200));
    }
    container.read(otpRevealedProvider.notifier).reveal(pinnedId!);
    // 图标从文件里读、SVG 解析好再拍
    await settle(tester, const Duration(seconds: 2));
    await shot(tester, 'app-otp');

    // 「+」菜单（深色）
    await night(tester, on: true);
    await tap(tester, find.byKey(const Key('otp-add')));
    await settle(tester);
    await shot(tester, 'app-otp-add');
    Navigator.of(tester.element(find.byType(CupertinoActionSheet))).pop();
    await tester.pumpAndSettle();
    await night(tester, on: false);
    web.close();
  });
}
