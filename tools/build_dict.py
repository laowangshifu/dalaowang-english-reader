#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""从 ECDICT 构建应用内置离线词典 dict.json

ECDICT (https://github.com/skywind3000/ECDICT, MIT) 字段：
word, phonetic, definition, translation, pos, collins, oxford, tag, bnc, frq, exchange, detail, audio

输出：
{"words": [[word, phonetic, translation, tags, exchange], ...], "lem": {form: lemma}}
tags 使用应用内等级 id: gz c4 c6 ky t4 t8 toefl ielts gre ox
"""
import csv, json, os, sys, re
from collections import OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'toolsdata', 'ecdict_full.csv')
OUT = os.path.join(HERE, '..', 'app', 'src', 'main', 'assets', 'dict.json')

TAG_MAP = {
    'zk': 'gz', 'gk': 'gz',
    'cet4': 'c4', 'cet6': 'c6', 'ky': 'ky',
    'tem4': 't4', 'tem8': 't8',
    'toefl': 'toefl', 'ielts': 'ielts', 'gre': 'gre',
}
EDITORIAL = {'ox': 1}  # 牛津 3000


def main():
    csv.field_size_limit(10 ** 7)
    entries = OrderedDict()   # word -> dict
    lem = {}
    total = 0
    kept = 0
    with open(SRC, newline='', encoding='utf-8') as f:
        r = csv.DictReader(f)
        for row in r:
            total += 1
            w = (row.get('word') or '').strip()
            if not w:
                continue
            lw = w.lower()
            if not re.fullmatch(r"[a-z][a-z'\-]*", lw):
                continue  # 只要纯英文单词（含连字符/撇号）
            trans = (row.get('translation') or '').strip()
            if not trans:
                continue
            tag_raw = (row.get('tag') or '').split()
            tags = []
            for t in tag_raw:
                if t in TAG_MAP:
                    tid = TAG_MAP[t]
                    if tid not in tags:
                        tags.append(tid)
            if (row.get('oxford') or '') == '1' and 'ox' not in tags:
                tags.append('ox')

            try:
                bnc = int(row.get('bnc') or 0)
            except ValueError:
                bnc = 0
            try:
                frq = int(row.get('frq') or 0)
            except ValueError:
                frq = 0
            try:
                collins = int(row.get('collins') or 0)
            except ValueError:
                collins = 0

            # 过滤：有考试标签 / 牛津收录 / 柯林斯星级 / 词频前 30000
            if not (tags or collins >= 1 or (0 < bnc <= 50000) or (0 < frq <= 50000)):
                continue

            phon = (row.get('phonetic') or '').strip()
            ex = (row.get('exchange') or '').strip()
            trans = trans.replace('\r', '').replace('\n', '\\n')

            prev = entries.get(lw)
            if prev is None:
                entries[lw] = {
                    'w': lw, 'p': phon, 't': trans, 'tags': list(tags), 'ex': ex,
                    'score': len(tags) * 10 + (1 if collins >= 3 else 0) + (10 if (0 < bnc <= 10000 or 0 < frq <= 10000) else 0),
                }
            else:
                # 合并：补音标/标签，保留更完整的释义
                if not prev['p'] and phon:
                    prev['p'] = phon
                for t in tags:
                    if t not in prev['tags']:
                        prev['tags'].append(t)
                if len(trans) > len(prev['t']) + 20:
                    prev['t'] = trans
                if not prev['ex'] and ex:
                    prev['ex'] = ex

            # 词形还原表：本词是某词的变化形式（0:lemma）
            if ex:
                for part in ex.split('/'):
                    if ':' not in part:
                        continue
                    k, v = part.split(':', 1)
                    k = k.strip()
                    v = v.strip().lower()
                    if not v or v == lw or ' ' in v:
                        continue
                    if k == '0':
                        lem.setdefault(lw, v)
                    else:
                        # k: s/p/d/i/3/r/t 等，本词(w) 的变形是 v
                        if v != lw and re.fullmatch(r"[a-z][a-z'\-]*", v):
                            lem.setdefault(v, lw)

    kept = len(entries)
    # 输出
    words = []
    for lw in sorted(entries.keys()):
        e = entries[lw]
        order = []
        for lv in ['gz', 'c4', 'c6', 'ky', 't4', 't8', 'toefl', 'ielts', 'gre']:
            if lv in e['tags']:
                order.append(lv)
        if 'ox' in e['tags']:
            order.append('ox')
        words.append([e['w'], e['p'], e['t'], ' '.join(order), e['ex']])

    # 清理 lemma：指向的词不在词库里的删掉（减少体积）
    lem2 = {}
    for form, base in sorted(lem.items()):
        if form in entries:
            continue
        if base in entries:
            lem2[form] = base

    data = {'v': 1, 'words': words, 'lem': lem2}
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))

    print('total rows:', total)
    print('kept words:', kept)
    print('lemma:', len(lem2))
    print('size MB:', round(os.path.getsize(OUT) / 1024 / 1024, 2))

    # 统计
    from collections import Counter
    c = Counter()
    for e in entries.values():
        for t in e['tags']:
            c[t] += 1
    print('tags:', dict(c))


if __name__ == '__main__':
    main()