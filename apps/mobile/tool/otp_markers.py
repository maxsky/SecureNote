# 验证码器验收的标记（M13 阶段 9，docs/17-testing.md 第 9 节「验证码器的验收」）：要找的明文由电脑生成，放在电脑上的一个 JSON 文件里
# （环境变量 SN_MARKERS 指着它，tool/otp_acceptance.py 写），不写进测试的源码：集成测试和 App 是同一个进程，
# 源码里的字面量会出现在内存里，内存扫描就没有意义了。
#
# - 种子：随机 20 字节。测试拿到的只是 Base32 字母表里的序号，逐个点 App 自带键盘的键输进去，不拼成字符串；
# - 发行方、账号名：随机的文字。测试要用系统输入法打进输入框，Dart 的堆里免不了有，内存里找到如实记下；
# - 恢复密钥：启用时测试把 OTPWard 给的字形序号报给电脑（markers-recovery），这里还原成文字和 32 字节的原文；
# - 对照：一定找得到的（条目 id），证明扫描确实读到了数据（markers-control）。
#
# 查询（tool/screens.py 的 SNHOST 转过来）：markers、markers-type issuer|account（用 adb 在当前焦点里打字：发行方、账号名
# 不经过测试，内存里找到的就是 App 自己留下的）、markers-recovery <序号…>、markers-control <文字>、
# memscan（要 adb root：读 App 进程全部有内容的内存，按标记找）。scan、logcat 的参数写 `@` 时也用这里的标记。
import json
import os
import re
import secrets
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
RECOVERY_SYMBOLS = 55
RECOVERY_GROUP = 5


def generate() -> dict:
    return {
        'seed': secrets.token_bytes(20).hex(),
        'issuer': f'Quokka{secrets.token_hex(4)}',
        'account': f'wombat.{secrets.token_hex(5)}@example.test',
        'recovery': None,
        'controls': [],
    }


def path() -> Path:
    value = os.environ.get('SN_MARKERS')
    if not value:
        raise RuntimeError('SN_MARKERS is not set (run through tool/otp_acceptance.py)')
    return Path(value)


def load() -> dict:
    return json.loads(path().read_text())


def save(markers: dict) -> None:
    path().write_text(json.dumps(markers, indent=2))


def base32(raw: bytes) -> str:
    bits = ''.join(f'{b:08b}' for b in raw)
    bits += '0' * (-len(bits) % 5)
    return ''.join(BASE32[int(bits[i:i + 5], 2)] for i in range(0, len(bits), 5))


def recovery_from_glyphs(glyphs: list[int]) -> dict:
    """OTPWard 的恢复密钥：34 字节（密钥 32 加校验 2）高位在前每 5 位一个字符，共 55 个，最后 3 位是补的 0"""
    if len(glyphs) != RECOVERY_SYMBOLS or any(not 0 <= g < 32 for g in glyphs):
        raise ValueError(f'expected {RECOVERY_SYMBOLS} glyph indices')
    text = ''.join(CROCKFORD[g] for g in glyphs)
    bits = ''.join(f'{g:05b}' for g in glyphs)[:34 * 8]
    raw = bytes(int(bits[i:i + 8], 2) for i in range(0, len(bits), 8))
    groups = [text[i:i + RECOVERY_GROUP] for i in range(0, len(text), RECOVERY_GROUP)]
    return {'text': text, 'grouped': '-'.join(groups), 'key': raw[:32].hex()}


def needles(markers: dict) -> list[tuple[str, str, bytes]]:
    """(标签, 编码, 字节)。文字按 UTF-8 和 UTF-16LE 都找（Java、WebView 的字符串是 UTF-16）"""
    found: list[tuple[str, str, bytes]] = []

    def text(label: str, value: str) -> None:
        found.append((label, 'utf-8', value.encode()))
        found.append((label, 'utf-16le', value.encode('utf-16-le')))

    seed = bytes.fromhex(markers['seed'])
    found.append(('seed', 'bytes', seed))
    text('seed-base32', base32(seed))
    text('issuer', markers['issuer'])
    text('account', markers['account'])
    if recovery := markers.get('recovery'):
        found.append(('recovery-key', 'bytes', bytes.fromhex(recovery['key'])))
        text('recovery-text', recovery['text'])
        text('recovery-grouped', recovery['grouped'])
    for control in markers.get('controls', []):
        text(f'control:{control}', control)
    return found


def for_test(markers: dict) -> dict:
    """给测试的：只有种子在字母表里的序号（发行方、账号名由 markers-type 打进去）"""
    seed = base32(bytes.fromhex(markers['seed']))
    return {'seed': [BASE32.index(c) for c in seed]}


def query(name: str, args: list[str], adb: list[str]) -> dict:
    markers = load()
    if name == 'markers':
        return for_test(markers)
    if name == 'markers-type':
        text = markers[args[0]]
        if not re.fullmatch(r'[A-Za-z0-9.@_-]+', text):
            raise ValueError('only plain ASCII can be typed with adb')
        subprocess.run([*adb, 'shell', 'input', 'text', text], check=True)
        return {'ok': True, 'length': len(text)}
    if name == 'markers-recovery':
        markers['recovery'] = recovery_from_glyphs([int(a) for a in args])
        save(markers)
        return {'ok': True, 'symbols': RECOVERY_SYMBOLS}
    if name == 'markers-control':
        markers.setdefault('controls', []).append(args[0])
        save(markers)
        return {'ok': True}
    raise ValueError(name)


def adb_shell(adb: list[str], command: str) -> str:
    return subprocess.run([*adb, 'shell', command], capture_output=True, text=True, check=False).stdout


SMAPS_HEAD = re.compile(r'^([0-9a-f]+)-([0-9a-f]+) (\S{4}) \S+ \S+ \S+\s*(.*)$')


def regions(adb: list[str], pid: str) -> list[dict]:
    """有常驻内容（Rss 大于 0）的映射。不看读写权限：root 经 /proc/<pid>/mem 读得到不可访问的页（锁定区、保护页）"""
    found: list[dict] = []
    current: dict | None = None
    for line in adb_shell(adb, f'cat /proc/{pid}/smaps').splitlines():
        head = SMAPS_HEAD.match(line)
        if head:
            current = {
                'start': int(head.group(1), 16),
                'end': int(head.group(2), 16),
                'perms': head.group(3),
                'name': head.group(4).strip(),
            }
            found.append(current)
        elif current is not None and line.startswith('Rss:'):
            current['rss'] = int(line.split()[1])
    return [r for r in found if r.get('rss', 0) > 0]


def read_region(adb: list[str], pid: str, region: dict) -> bytes:
    page = 4096
    command = (
        f'dd if=/proc/{pid}/mem bs={page} skip={region["start"] // page} '
        f'count={(region["end"] - region["start"]) // page} 2>/dev/null'
    )
    return subprocess.run([*adb, 'exec-out', command], capture_output=True, check=False).stdout


def scan_memory(adb: list[str], package: str, needles: list[tuple[str, str, bytes]]) -> dict:
    if adb_shell(adb, 'id -u').strip() != '0':
        return {'error': 'adb is not running as root: `adb root` first (an emulator with a google_apis image)'}
    pid = adb_shell(adb, f'pidof {package}').split()
    if not pid:
        return {'error': f'{package} is not running'}
    chosen = regions(adb, pid[0])
    hits: dict[tuple[str, str], dict] = {}
    total = unread = 0
    with ThreadPoolExecutor(max_workers=6) as pool:
        for region, data in zip(chosen, pool.map(lambda r: read_region(adb, pid[0], r), chosen)):
            if not data:
                unread += 1
                continue
            total += len(data)
            for label, encoding, needle in needles:
                count = data.count(needle)
                if count:
                    entry = hits.setdefault((label, encoding), {'marker': label, 'encoding': encoding, 'count': 0,
                                                                'regions': []})
                    entry['count'] += count
                    where = f'{region["perms"]} {region["name"] or "[anon]"}'
                    if where not in entry['regions']:
                        entry['regions'].append(where)
    return {
        'pid': int(pid[0]),
        'regions': len(chosen),
        'unread': unread,
        'bytes': total,
        'hits': sorted(hits.values(), key=lambda h: (h['marker'], h['encoding'])),
    }
