// 对话框在手机上的样子（core/ui/app_dialog.dart），用 App 里真的文字：移入私密笔记本的确认（两个按钮）、无障碍的
// 提示（三个按钮）、再次验证主密码（带输入框）。手机设置里的字号由电脑在跑之前设，平常的和调到最大的各截一遍，
// 看按钮的字是不是完整。不用实例：
//   adb shell settings put system font_scale 2.0      （跑完设回 1.0）
//   uv run --no-project python3.13 tool/screens.py --out build/screens/dialogs-200 -- \
//     flutter test integration_test/dialogs_test.dart -d emulator-5554
import 'package:cupertino_ui/cupertino_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:securenote/core/theme/app_theme.dart';
import 'package:securenote/core/ui/app_dialog.dart';
import 'package:securenote/core/ui/dialogs.dart';
import 'package:securenote/features/vault/reauth_dialog.dart';
import 'package:securenote/l10n/app_localizations.dart';

void log(String line) {
  // ignore: avoid_print
  print(line);
}

Future<void> shot(WidgetTester tester, String name) async {
  await tester.pumpAndSettle();
  log('SNSHOT $name');
  await Future<void>.delayed(const Duration(seconds: 2));
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized().framePolicy =
      LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('对话框：两个按钮、三个按钮、带输入框，按手机设置的字号', (tester) async {
    late BuildContext context;
    await tester.pumpWidget(
      ProviderScope(
        child: CupertinoApp(
          debugShowCheckedModeBanner: false,
          theme: appTheme(brandColor),
          locale: const Locale('zh', 'CN'),
          localizationsDelegates: const [AppLocalizations.delegate, ...GlobalCupertinoLocalizations.delegates],
          supportedLocales: AppLocalizations.supportedLocales,
          home: CupertinoPageScaffold(
            navigationBar: const CupertinoNavigationBar(middle: Text('对话框')),
            child: Builder(
              builder: (inner) {
                context = inner;
                return const SizedBox.expand();
              },
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final l10n = AppLocalizations.of(context);
    final scale = MediaQuery.textScalerOf(context).scale(14) / 14;
    log('text scale for 14: $scale');

    // 移入私密笔记本的确认：两个按钮
    showCupertinoDialog<void>(
      context: context,
      builder: (dialogContext) => AppDialog(
        title: Text(l10n.zoneInNoteTitle),
        content: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(l10n.zoneInNote('移入的工资单'), textAlign: TextAlign.start),
            const SizedBox(height: 8),
            Text(l10n.zoneInResidue, textAlign: TextAlign.start),
          ],
        ),
        actions: [
          AppDialogAction(onPressed: () => Navigator.of(dialogContext).pop(), child: Text(l10n.cancel)),
          AppDialogAction(
            key: const Key('two-confirm'),
            isDefaultAction: true,
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: Text(l10n.zoneMoveIn),
          ),
        ],
      ),
    );
    await shot(tester, '90-dialog-two');
    await tester.tap(find.byKey(const Key('two-confirm')));
    await tester.pumpAndSettle();

    // 无障碍的提示：三个按钮
    showCupertinoDialog<void>(
      context: context,
      builder: (dialogContext) => AppDialog(
        title: Text(l10n.a11yTitle),
        content: Text('${l10n.a11yMessage}\n· 探针（普通服务）（无障碍探针）', textAlign: TextAlign.start),
        actions: [
          AppDialogAction(onPressed: () => Navigator.of(dialogContext).pop(), child: Text(l10n.a11yContinue)),
          AppDialogAction(onPressed: () => Navigator.of(dialogContext).pop(), child: Text(l10n.a11yTurnOff)),
          AppDialogAction(
            key: const Key('three-cancel'),
            isDefaultAction: true,
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: Text(l10n.cancel),
          ),
        ],
      ),
    );
    await shot(tester, '91-dialog-three');
    await tester.tap(find.byKey(const Key('three-cancel')));
    await tester.pumpAndSettle();

    // 普通的确认（showConfirm）
    final confirm = showConfirm(
      context,
      title: l10n.zoneNeedUnlockTitle,
      message: l10n.zoneNeedUnlock,
      confirmText: l10n.zoneGoUnlock,
      confirmKey: const Key('confirm-go'),
    );
    await shot(tester, '92-dialog-confirm');
    await tester.tap(find.byKey(const Key('confirm-go')));
    await tester.pumpAndSettle();
    expect(await confirm, isTrue);

    // 再次验证主密码：带输入框，键盘弹出时往上让
    final reauth = showReauthDialog(context);
    await tester.pumpAndSettle();
    await tester.showKeyboard(find.byKey(const Key('reauth-password')));
    await Future<void>.delayed(const Duration(seconds: 1));
    await shot(tester, '93-dialog-field');
    await tester.tap(find.byKey(const Key('reauth-cancel')));
    await tester.pumpAndSettle();
    expect(await reauth, isFalse);
  });
}
