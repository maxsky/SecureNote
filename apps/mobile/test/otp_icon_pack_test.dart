// 验证码器的图标包（M13 阶段 7 第 7 步）：解开两种格式、核对哈希、本机的存放、按发行方匹配和搜索。都在本机，不发请求。
import 'dart:io';
import 'dart:typed_data';

import 'package:archive/archive.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:securenote/domain/otp/icons/icon_library.dart';
import 'package:securenote/domain/otp/icons/icon_pack.dart';
import 'package:securenote/domain/otp/icons/icon_pack_parser.dart';
import 'package:securenote/domain/otp/icons/icon_store.dart';
import 'package:securenote/domain/otp/icons/otp_icons.dart';

import 'support/fake_icons.dart';

OtpIconPack aegis() =>
    parseAegisPack(sampleAegis(), id: 'aegis-icons', name: 'aegis-icons', version: '2026-07-01').pack;

OtpIconPack simple() =>
    parseSimpleIconsPack(sampleSimpleIcons(), id: 'simple-icons', name: 'Simple Icons', version: '16.41.0').pack;

void main() {
  group('解开', () {
    test('Aegis：名字取文件名，发行方和名字都是匹配键；变体、通用图标不参与自动匹配', () {
      final parsed = parseAegisPack(sampleAegis(), id: 'aegis-icons', name: 'aegis-icons', version: '2026-07-01');
      final byName = {for (final e in parsed.pack.entries) e.name: e};
      expect(byName.keys, ['GitHub', 'Microsoft', 'GitHub bg.var', 'Key']);
      expect(byName['Microsoft']!.keys, containsAll(['microsoft', 'microsoftaccount']));
      expect(byName['GitHub']!.suggest, isTrue);
      expect(byName['GitHub bg.var']!.suggest, isFalse);
      expect(byName['Key']!.suggest, isFalse);
      expect(byName['GitHub']!.kind, OtpIconKind.svg);
      final github = byName['GitHub']!;
      expect(
        String.fromCharCodes(parsed.blob.sublist(github.offset, github.offset + github.length)),
        contains('<circle'),
      );
    });

    test('Aegis：导入的用包自己的名字和版本，id 是 import- 加 uuid；同一个包导入两次 id 不变', () {
      final bytes = aegisZip(
        [
          ('icons/A.svg', 'A', ['A']),
        ],
        uuid: 'ABCDEF12-0000-4000-8000-000000000001',
        name: 'My pack',
        version: 3,
      );
      final pack = parseAegisPack(bytes, importedAt: 1).pack;
      expect(pack.id, 'import-abcdef12-0000-4000-8000-000000000001');
      expect((pack.name, pack.version, pack.imported), ('My pack', '3', true));
      expect(iconPackIdPattern.hasMatch(pack.id), isTrue);
    });

    test('Aegis：重名的用带目录的名字；不认识的格式、太大的、清单里有但文件不在的跳过', () {
      final bytes = aegisZip(
        [
          ('icons/1_Primary/Privacy.svg', 'Privacy', ['Privacy']),
          ('icons/3_Generic/Privacy.svg', 'Privacy', ['Privacy']),
          ('icons/1_Primary/Old.gif', 'Old', ['Old']),
          ('icons/1_Primary/Huge.svg', 'Huge', ['Huge']),
          ('icons/1_Primary/Logo.png', 'Logo', ['Logo']),
        ],
        extra: {'icons/1_Primary/Huge.svg': 'x' * (maxIconBytes + 1)},
        extraBytes: {'icons/1_Primary/Logo.png': pngHeader(256, 256)},
      );
      final archive = ZipDecoder().decodeBytes(bytes);
      expect(archive.findFile('icons/1_Primary/Huge.svg'), isNotNull);
      final names = parseAegisPack(bytes, id: 'p', name: 'p', version: '1').pack.entries.map((e) => (e.name, e.kind));
      expect(names, [('Privacy', OtpIconKind.svg), ('3_Generic/Privacy', OtpIconKind.svg), ('Logo', OtpIconKind.png)]);
    });

    test('Aegis：没有 pack.json、不是 zip、一个图标都没有时报格式不对', () {
      expect(
        () => parseAegisPack(
          aegisZip([
            ('icons/A.svg', 'A', ['A']),
          ], withManifest: false),
          id: 'p',
          name: 'p',
          version: '1',
        ),
        throwsA(isA<IconPackFormatException>()),
      );
      expect(() => parseAegisPack(sampleSimpleIcons(), importedAt: 1), throwsA(isA<IconPackFormatException>()));
      expect(() => parseAegisPack(aegisZip([]), importedAt: 1), throwsA(isA<IconPackFormatException>()));
    });

    test('上限：PNG、JPEG 头里写的宽高超过 2048 的跳过，读不出宽高的也跳过；pack.json 太大不解开', () {
      final bytes = aegisZip(
        [
          ('icons/Small.png', 'Small', ['Small']),
          ('icons/Wide.png', 'Wide', ['Wide']),
          ('icons/Photo.jpg', 'Photo', ['Photo']),
          ('icons/Poster.jpeg', 'Poster', ['Poster']),
          ('icons/Fake.png', 'Fake', ['Fake']),
        ],
        extraBytes: {
          'icons/Small.png': pngHeader(512, 512),
          'icons/Wide.png': pngHeader(30000, 16),
          'icons/Photo.jpg': jpegHeader(2048, 1024),
          'icons/Poster.jpeg': jpegHeader(800, 9000),
          'icons/Fake.png': circleSvg('#000').codeUnits,
        },
      );
      final names = parseAegisPack(bytes, id: 'p', name: 'p', version: '1').pack.entries.map((e) => (e.name, e.kind));
      expect(names, [('Small', OtpIconKind.png), ('Photo', OtpIconKind.jpeg)]);

      final huge = aegisZip([
        ('icons/A.svg', 'A', ['A']),
      ], name: ' ' * maxManifestBytes);
      expect(
        () => parseAegisPack(huge, id: 'p', name: 'p', version: '1'),
        throwsA(isA<IconPackFormatException>().having((e) => e.message, 'message', 'pack.json too large')),
      );
    });

    test('上限：tgz 解出来超过 64 MiB（压缩炸弹）不解开', () {
      final bomb = GZipEncoder().encodeBytes(
        TarEncoder().encodeBytes(Archive()..addFile(ArchiveFile.bytes('package/x', Uint8List(maxPackBytes + 1)))),
      );
      expect(bomb.length, lessThan(1024 * 1024));
      expect(
        () => parseSimpleIconsPack(bomb, id: 's', name: 's', version: '1'),
        throwsA(isA<IconPackFormatException>().having((e) => e.message, 'message', 'too large')),
      );
    });

    test('Simple Icons：名字是 slug，标题和各种别名都是匹配键，带品牌色，种类是单色图形', () {
      final pack = simple();
      final riot = pack.entries.firstWhere((e) => e.name == 'riotgames');
      expect(riot.title, 'Riot Games');
      expect(riot.keys, containsAll(['riotgames', 'riot']));
      expect(riot.color, 0xEB0029);
      expect(riot.kind, OtpIconKind.glyph);
      expect(riot.suggest, isTrue);
    });

    test('核对：长度、SHA-256 对不上不解开；格式不认识也不解开', () {
      final bytes = sampleAegis();
      final hash = sha256Hex(bytes);
      final ok = verifyAndParse(bytes, 'aegis-icons', 'aegis-icons', 'v', 'aegis', bytes.length, hash);
      expect(ok.pack.sha256, hash);
      expect(
        () => verifyAndParse(bytes, 'aegis-icons', 'aegis-icons', 'v', 'aegis', bytes.length + 1, hash),
        throwsA(isA<IconPackFormatException>()),
      );
      expect(
        () => verifyAndParse(bytes, 'aegis-icons', 'aegis-icons', 'v', 'aegis', bytes.length, '0' * 64),
        throwsA(isA<IconPackFormatException>()),
      );
      expect(
        () => verifyAndParse(bytes, 'x', 'x', 'v', 'favicons', bytes.length, hash),
        throwsA(isA<IconPackFormatException>()),
      );
    });
  });

  group('匹配', () {
    final library = OtpIconLibrary([simple(), aegis()]);

    String? matched(String issuer, [String field = '']) {
      final icon = library.resolve(issuer, field);
      return icon?.field;
    }

    test('前面的包里有的不看后面的：同时有 GitHub 时用 aegis-icons 的', () {
      expect(OtpIconLibrary([simple(), aegis()]).packs.map((p) => p.id), ['simple-icons', 'aegis-icons']);
      final ordered = OtpIconLibrary([aegis(), simple()]);
      expect(ordered.resolve('GitHub', '')!.field, 'aegis-icons:GitHub');
      expect(ordered.resolve('Riot Games', '')!.field, 'simple-icons:riotgames');
    });

    test('下载的按实例给的先后排（存在索引里），和目录里列出来的顺序无关', () {
      final a = parseAegisPack(sampleAegis(), id: 'aegis-icons', name: 'a', version: '1', rank: 0).pack;
      final b = parseSimpleIconsPack(sampleSimpleIcons(), id: 'simple-icons', name: 's', version: '1', rank: 1).pack;
      expect(OtpIconLibrary([b, a]).packs.map((p) => p.id), ['aegis-icons', 'simple-icons']);
      expect(OtpIconLibrary([b, a]).resolve('GitHub', '')!.field, 'aegis-icons:GitHub');
      expect(OtpIconPack.fromJson(a.toJson())!.rank, 0);
    });

    test('大小写、空格、标点不管；像域名的取主域名；再从后往前去掉词', () {
      final ordered = OtpIconLibrary([aegis(), simple()]);
      expect(ordered.resolve('github', '')!.field, 'aegis-icons:GitHub');
      expect(ordered.resolve('Git Hub', '')!.field, 'aegis-icons:GitHub');
      expect(ordered.resolve('github.com', '')!.field, 'aegis-icons:GitHub');
      expect(ordered.resolve('accounts.github.com', '')!.field, 'aegis-icons:GitHub');
      expect(ordered.resolve('x.com', '')!.field, 'simple-icons:x');
      expect(ordered.resolve('Huawei Cloud', '')!.field, 'simple-icons:huawei');
      expect(ordered.resolve('Microsoft Azure DevOps', '')!.field, 'aegis-icons:Microsoft');
      expect(ordered.resolve('Riot', '')!.field, 'simple-icons:riotgames');
    });

    test('找不到、指定首字母时没有图标；变体、通用图标不会被自动匹配到', () {
      expect(matched('Some Bank'), isNull);
      expect(matched(''), isNull);
      expect(matched('GitHub', otpIconLetter), isNull);
      expect(matched('Key'), isNull);
      // 变体自己不会被匹配到；按词退回时落到 GitHub 本身
      expect(matched('GitHub bg.var'), 'simple-icons:github');
    });

    test('指定了包里的一个就用它；这台手机上没有那个包、那个图标时退回自动匹配', () {
      expect(matched('GitHub', 'aegis-icons:Key'), 'aegis-icons:Key');
      expect(matched('GitHub', 'simple-icons:snapchat'), 'simple-icons:snapchat');
      expect(matched('GitHub', 'import-1234abcd:GitHub'), 'simple-icons:github');
      expect(matched('GitHub', 'aegis-icons:Nope'), 'simple-icons:github');
      expect(matched('GitHub', 'future-syntax'), 'simple-icons:github');
    });

    test('导入的排在下载的前面，后导入的在前', () {
      final first = parseAegisPack(
        aegisZip([
          ('icons/G.svg', 'GitHub', ['GitHub']),
        ], uuid: '11111111-1111'),
        importedAt: 1,
      ).pack;
      final second = parseAegisPack(
        aegisZip([
          ('icons/G.svg', 'GitHub', ['GitHub']),
        ], uuid: '22222222-2222'),
        importedAt: 2,
      ).pack;
      final lib = OtpIconLibrary([aegis(), first, simple(), second]);
      expect(lib.packs.map((p) => p.id), [
        'import-22222222-2222',
        'import-11111111-1111',
        'aegis-icons',
        'simple-icons',
      ]);
      expect(lib.resolve('GitHub', '')!.field, 'import-22222222-2222:G');
    });

    test('搜索：整个相等的在前，其次是开头相同的，再是含有的；包括不参与自动匹配的', () {
      final ordered = OtpIconLibrary([aegis(), simple()]);
      final found = ordered.search('git').map((i) => i.field).toList();
      expect(found, ['aegis-icons:GitHub', 'aegis-icons:GitHub bg.var', 'simple-icons:github']);
      expect(ordered.search('GitHub').first.field, 'aegis-icons:GitHub');
      expect(ordered.search('').length, 4 + 5);
      expect(ordered.search('zzz'), isEmpty);
    });

    test('自动匹配试的键', () {
      expect(candidateKeys('Microsoft Azure DevOps'), ['microsoftazuredevops', 'microsoftazure', 'microsoft']);
      expect(candidateKeys('accounts.google.com'), ['accountsgooglecom', 'google']);
      expect(candidateKeys('X'), ['x']);
      expect(candidateKeys('  '), isEmpty);
    });
  });

  group('本机的存放', () {
    late Directory temp;
    setUp(() => temp = Directory.systemTemp.createTempSync('sn-icons-'));
    tearDown(() => temp.deleteSync(recursive: true));

    test('写入、读回索引和每个图标；同 id 再写一次整个换掉；删掉', () async {
      final store = OtpIconStore(temp);
      final parsed = parseAegisPack(
        sampleAegis(),
        id: 'aegis-icons',
        name: 'aegis-icons',
        version: '1',
        sha256: 'a' * 64,
      );
      await store.save(parsed);
      var packs = await store.loadAll();
      expect(packs.single.id, 'aegis-icons');
      expect(packs.single.sha256, 'a' * 64);
      final github = packs.single.entries.first;
      final bytes = await store.read('aegis-icons', github);
      expect(String.fromCharCodes(bytes!), contains('<circle'));

      await store.save(
        parseAegisPack(
          aegisZip([
            ('icons/Only.svg', 'Only', ['Only']),
          ]),
          id: 'aegis-icons',
          name: 'a',
          version: '2',
        ),
      );
      packs = await store.loadAll();
      expect(packs.single.version, '2');
      expect(packs.single.entries.map((e) => e.name), ['Only']);
      expect(temp.listSync(recursive: true).where((f) => f.path.contains('.staging')), isEmpty);

      await store.delete('aegis-icons');
      expect(await store.loadAll(), isEmpty);
      expect(await store.read('aegis-icons', github), isNull);
    });

    test('索引坏了、格式不认识、目录名不合规的当作没有', () async {
      final store = OtpIconStore(temp);
      await store.save(parseAegisPack(sampleAegis(), id: 'aegis-icons', name: 'a', version: '1'));
      File('${store.dir.path}/aegis-icons/index.json').writeAsStringSync('{"format": 99}');
      Directory('${store.dir.path}/Bad Name').createSync();
      expect(await store.loadAll(), isEmpty);
      expect(() => store.incoming('../escape'), throwsArgumentError);
    });
  });
}
