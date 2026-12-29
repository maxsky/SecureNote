# 中文输入法的自动测试（integration_test/ime_test.dart，docs/17-testing.md 第 9 节）在电脑上做的事：
# 按屏幕键盘上的键、长按、切换 Gboard 的「Inline composing」。由 tool/screens.py 的 `SNHOST` 调用。
#
# 键位默认从键盘窗口的无障碍树里按名字找（Gboard 的每个键都有 content-desc：字母就是字母本身，删除键叫「删除」……），
# 换屏幕尺寸、Gboard 版本都不用改。树里没有键的输入法（比如一些第三方输入法）用键位文件：tool/screens.py --ime-keys <文件>，
# 格式见 tool/ime_keys/ 里的样例（M9 的 ime_drive.py 用的同一种）。
#
# 要按的键是一串记号：`p:<全拼>`（逐个字母按；键位文件的 _words 可以换成这个输入法的编码，比如双拼），
# `d:<全拼>`（按这个词的编码有几个字母就按几次删除键），
# `DEL`、`SPACE`、`ENTER`、`SYM`（切到符号键盘）、`ABC`（切回字母键盘），以及符号本身（`#`、`-`）。
import json
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

# Gboard 里这些键的名字（中文界面、英文界面）。回车键的名字随输入框变（换行、完成、搜索……），都不认识时取空格键那一行
# 最右边的键
NAMES = {
    'DEL': ('删除', 'Delete'),
    'SPACE': ('空格键', 'Space'),
    'SYM': ('符号键盘', 'Symbol keyboard', '?123'),
    'ABC': ('字母键盘', 'Letter keyboard', 'ABC'),
    'ENTER': ('Enter 键', '回车', '换行', 'Enter', 'Return', '完成', 'Done', '发送', 'Send', '前往', 'Go',
              '搜索', 'Search', '下一步', 'Next'),
}
BOUNDS = re.compile(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]')
PAUSE = 0.12


def _center(bounds: str) -> tuple[int, int]:
    x1, y1, x2, y2 = map(int, BOUNDS.fullmatch(bounds).groups())
    return (x1 + x2) // 2, (y1 + y2) // 2


class Keyboard:
    """屏幕键盘。按名字找键时，每一层（字母、符号）的键位导出一次之后记住，找不到时再导出一次"""

    def __init__(self, adb: list[str], fixed: Path | None = None):
        self.adb = adb
        self.fixed: dict | None = None
        self.words: dict[str, str] = {}
        if fixed:
            loaded = json.loads(fixed.read_text(encoding='utf-8'))
            self.fixed = {k: v for k, v in loaded.items() if not k.startswith('_')}
            self.words = loaded.get('_words', {})
        self.layers: dict[str, dict[str, tuple[int, int]]] = {}
        self.layer = 'letters'
        self.title: str | None = None

    def _dump(self) -> dict[str, tuple[int, int]]:
        """键盘窗口里每个有名字的节点的中心；顺便记下窗口标题（比如「简体中文 (拼音)」）"""
        raw = subprocess.run([*self.adb, 'exec-out', 'uiautomator', 'dump', '--windows', '/dev/tty'],
                             capture_output=True, check=False).stdout.decode('utf-8', 'replace')
        end = raw.rfind('</displays>')
        if end < 0:
            raise RuntimeError('uiautomator dump failed')
        root = ET.fromstring(raw[:end + len('</displays>')])
        for window in root.iter('window'):
            if window.get('type') != 'TYPE_INPUT_METHOD':
                continue
            self.title = window.get('title')
            keys: dict[str, tuple[int, int]] = {}
            for node in window.iter('node'):
                name = node.get('content-desc') or node.get('text') or ''
                # 同一个名字有外框和里面的字两个节点，中心差不多，用先出现的
                if name and name not in keys:
                    keys[name] = _center(node.get('bounds', '[0,0][0,0]'))
            return keys
        raise RuntimeError('no keyboard on screen')

    def reset(self) -> dict:
        """换了输入框（或者键盘可能变了）：忘掉记下的键位，重新导出当前这一层（应该是字母键盘）"""
        self.layers.clear()
        self.layer = 'letters'
        if self.fixed is not None:
            return {'ok': True, 'title': None, 'fixed': True}
        keys = self._dump()
        self.layers['letters'] = keys
        missing = [c for c in 'abcdefghijklmnopqrstuvwxyz' if c not in keys]
        return {'ok': True, 'title': self.title, 'bottomRow': self._bottom_row(keys), 'missingLetters': missing}

    @staticmethod
    def _bottom_row(keys: dict[str, tuple[int, int]]) -> list[str]:
        """和空格键在同一行的键，从左到右"""
        space = next((keys[name] for name in NAMES['SPACE'] if name in keys), None)
        if space is None:
            return []
        row = [(position[0], name) for name, position in keys.items() if abs(position[1] - space[1]) <= 20]
        return [name for _, name in sorted(row)]

    def _locate(self, key: str) -> tuple[int, ...] | None:
        if self.fixed is not None:
            value = self.fixed.get(key)
            return tuple(value) if value else None
        names = NAMES.get(key, (key,))
        for attempt in range(2):
            keys = self.layers.get(self.layer)
            if keys is None or attempt == 1:
                keys = self.layers[self.layer] = self._dump()
            for name in names:
                if name in keys:
                    return keys[name]
            if key == 'ENTER':
                # 回车键的名字随输入框和 Gboard 的版本变：名字都不认识时，取和空格键同一行最右边的键
                row = self._bottom_row(keys)
                if row:
                    return keys[row[-1]]
        raise RuntimeError(f'key {key!r} not found on the {self.layer} layer (keyboard {self.title!r})')

    def _tap(self, position: tuple[int, ...]) -> None:
        if len(position) == 4:  # 滑动（有的输入法在字母键上往下滑出符号）
            subprocess.run([*self.adb, 'shell', 'input', 'swipe', *map(str, position), '150'], check=True)
            time.sleep(PAUSE + 0.15)
        else:
            subprocess.run([*self.adb, 'shell', 'input', 'tap', str(position[0]), str(position[1])], check=True)

    def press(self, tokens: list[str]) -> dict:
        pressed = 0
        for token in tokens:
            if token.startswith(('p:', 'd:')):
                # p: 逐个字母按这个词的编码；d: 按同样多次删除键（把组合中的拼音删光）
                for letter in self.words.get(token[2:], token[2:]):
                    self._tap(self._locate(letter if token[0] == 'p' else 'DEL'))
                    pressed += 1
                    time.sleep(PAUSE)
                continue
            position = self._locate(token)
            if position is None:
                continue  # 这个输入法不需要这一步（比如有的 14 键输入法不用切符号键盘）
            self._tap(position)
            pressed += 1
            if token == 'SYM':
                self.layer = 'symbols'
            elif token == 'ABC':
                self.layer = 'letters'
            time.sleep(PAUSE + 0.15)
        return {'ok': True, 'pressed': pressed}


def long_press(adb: list[str], x: int, y: int) -> dict:
    subprocess.run([*adb, 'shell', 'input', 'swipe', str(x), str(y), str(x), str(y), '900'], check=True)
    time.sleep(1.0)
    return {'ok': True}


# ---------------------------------------------------------------------------
# Gboard 的「Inline composing」（设置 → Languages → 简体中文 → 拼音页上）：打开时拼音字母先作为组合中的文字写进编辑器，
# 编辑器的毛病多出在这里。从电脑上打开 Gboard 的设置，按文字找到这一行的开关
# ---------------------------------------------------------------------------

def _screen(adb: list[str]) -> list[ET.Element]:
    raw = subprocess.run([*adb, 'exec-out', 'uiautomator', 'dump', '/dev/tty'],
                         capture_output=True, check=False).stdout.decode('utf-8', 'replace')
    end = raw.rfind('</hierarchy>')
    if end < 0:
        return []
    return list(ET.fromstring(raw[:end + len('</hierarchy>')]).iter('node'))


def _tap_text(adb: list[str], texts: tuple[str, ...]) -> None:
    for _ in range(10):
        for node in _screen(adb):
            if node.get('text') in texts:
                x, y = _center(node.get('bounds', ''))
                subprocess.run([*adb, 'shell', 'input', 'tap', str(x), str(y)], check=True)
                time.sleep(1.5)
                return
        time.sleep(0.5)
    raise RuntimeError(f'none of {texts} on screen')


def _inline_switch(adb: list[str]) -> tuple[bool, tuple[int, int]] | None:
    """「Inline composing」那一行的开关：和这行字在同一高度、可以勾选的节点"""
    nodes = _screen(adb)
    label = next((n for n in nodes if n.get('text') == 'Inline composing'), None)
    if label is None:
        return None
    _, top, _, bottom = map(int, BOUNDS.fullmatch(label.get('bounds', '')).groups())
    for node in nodes:
        if node.get('checkable') != 'true':
            continue
        x1, y1, x2, y2 = map(int, BOUNDS.fullmatch(node.get('bounds', '')).groups())
        if y1 <= bottom and y2 >= top:
            return node.get('checked') == 'true', ((x1 + x2) // 2, (y1 + y2) // 2)
    return None


def set_inline_composing(adb: list[str], on: bool) -> dict:
    """打开或关掉，返回之前是什么。做完回到桌面（调用的地方再把 App 带回前台）"""
    # Gboard 的设置页不对外公开，从系统设置的「屏幕键盘」列表点进去。清掉上次留下的任务，从列表开始
    # （0x10008000 是 NEW_TASK | CLEAR_TASK；不结束 Gboard 本身：那样键盘也没了）
    subprocess.run([*adb, 'shell', 'am', 'start', '-f', '0x10008000', '-a',
                    'android.settings.INPUT_METHOD_SETTINGS'], capture_output=True, check=True)
    time.sleep(2)
    try:
        _tap_text(adb, ('Gboard',))
        _tap_text(adb, ('Languages', '语言'))
        _tap_text(adb, ('简体中文',))
        found = None
        for _ in range(10):
            found = _inline_switch(adb)
            if found:
                break
            time.sleep(0.5)
        if found is None:
            raise RuntimeError('the Inline composing switch is not on screen')
        before, (x, y) = found
        if before != on:
            subprocess.run([*adb, 'shell', 'input', 'tap', str(x), str(y)], check=True)
            time.sleep(1)
            after = _inline_switch(adb)
            if after is None or after[0] != on:
                raise RuntimeError('the Inline composing switch did not change')
        return {'ok': True, 'before': before, 'now': on}
    finally:
        # 回桌面，不按返回键：出错时停在哪一页都不确定，多按的返回键可能落到 App 里
        subprocess.run([*adb, 'shell', 'input', 'keyevent', 'KEYCODE_HOME'], capture_output=True, check=False)
        time.sleep(0.5)
