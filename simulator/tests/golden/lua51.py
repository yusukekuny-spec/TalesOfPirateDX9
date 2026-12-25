"""Answers the recorded calls with Lua 5.1, the version of the game server.

    pip install lupa
    GOLDEN_CALLS=/tmp/calls.json npx vitest run tests/golden
    python3 tests/golden/lua51.py /tmp/calls.json tests/golden/lua51.json
"""
import hashlib
import json
import struct
import sys

from lupa import lua51


def canonical(text):
    def walk(v):
        if isinstance(v, bool):
            return 'true' if v else 'false'
        if v is None:
            return 'null'
        if isinstance(v, (int, float)):
            digits, exponent = ('%.8e' % float(v)).split('e')
            if float(v) == 0:
                digits = '0.00000000'
            return '%se%s%d' % (digits, '-' if exponent[0] == '-' else '+', int(exponent[1:]))
        if isinstance(v, list):
            return '[' + ','.join(map(walk, v)) + ']'
        if isinstance(v, dict):
            return '{' + ','.join(k + ':' + walk(v[k]) for k in sorted(v)) + '}'
        return v

    if not text:
        return ''
    try:
        return walk(json.loads(text))
    except ValueError:
        return text


def main():
    source, target = sys.argv[1:]
    with open(source, encoding='utf-8') as f:
        spec = json.load(f)
    lua = lua51.LuaRuntime(encoding='utf-8')
    lua.execute(spec['host'])
    lua.execute('SIM.float = ...', lambda v: struct.unpack('<f', struct.pack('<f', v))[0])
    for name, text in spec['files'].items():
        lua.execute('local name, text = ...; SIM.files[name] = text', name, text)
    lua.execute(spec['start'])
    answers = []
    for call in spec['calls']:
        out = lua.execute(call)
        text = canonical(out if isinstance(out, str) else '')
        answers.append(hashlib.sha256(text.encode()).hexdigest()[:16])
    calls = hashlib.sha256('\n'.join(spec['calls']).encode()).hexdigest()
    with open(target, 'w', encoding='utf-8') as f:
        json.dump({'calls': calls, 'answers': answers}, f, indent=0)
        f.write('\n')
    print(len(answers), 'answers')


main()
