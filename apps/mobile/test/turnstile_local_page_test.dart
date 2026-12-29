import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/features/connect/turnstile_local_page.dart';

String page({String siteKey = '0x4AAAAAAAsite', bool dark = false, String language = 'zh'}) => turnstileLocalPage(
  siteKey: siteKey,
  dark: dark,
  language: language,
  background: '#ffffff',
  channel: 'SecureNoteTurnstile',
);

void main() {
  test('小部件的选项和 Web 的小页面一致', () {
    expect(page(), contains('{"sitekey":"0x4AAAAAAAsite","action":"login","theme":"light","language":"zh-cn"}'));
    expect(page(dark: true, language: 'en'), contains('"theme":"dark","language":"en"'));
    expect(page(), contains('window["SecureNoteTurnstile"]'));
  });

  test('除了 Cloudflare 的脚本，页面不请求别的地址（请求实例会被 Access 拦下）', () {
    final urls = RegExp(r'https?://[^\s"\x27]+').allMatches(page()).map((m) => m[0]);
    expect(urls, ['https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit']);
    expect(page(), isNot(contains('fetch(')));
  });

  test('站点密钥里的特殊字符不会跑出脚本', () {
    final html = page(siteKey: '"</script><img src=x>');
    expect(html, isNot(contains('</script><img')));
    expect(html, contains(r'\"\u003c/script>'));
  });
}
