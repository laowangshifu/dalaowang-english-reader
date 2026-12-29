# 第三方组件与数据声明

本项目的应用代码（Java、HTML、CSS、JavaScript、图标、词库构建脚本）为原创，采用 MIT License（见 [LICENSE](LICENSE)）。

以下第三方数据与依赖按其各自许可证使用：

## 1. ECDICT 词库

- 用途：`app/src/main/assets/dict.json` 由 ECDICT 的 `ecdict.csv` 精简生成（58,226 词条 + 32,607 条词形还原映射）
- 来源：https://github.com/skywind3000/ECDICT
- 许可证：MIT License

```
MIT License

Copyright (c) 2025 Linwei

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 2. Project Gutenberg 示例书

- 用途：`app/src/main/assets/sample/alice.epub`（*Alice's Adventures in Wonderland*，Lewis Carroll）、`sherlock.epub`（*The Adventures of Sherlock Holmes*，Arthur Conan Doyle）
- 来源：https://www.gutenberg.org/ebooks/11 、https://www.gutenberg.org/ebooks/1661
- 状态：Project Gutenberg 公版书（Public Domain，美国）
- 说明：Project Gutenberg 商标不适用于本项目；示例书文件中的 PG 许可头未作修改

## 3. AndroidX

- 组件：`androidx.appcompat:appcompat:1.7.0`、`androidx.webkit:webkit:1.11.0`
- 许可证：Apache License 2.0
- 来源：https://developer.android.com/jetpack/androidx

## 4. 说明

- 本项目为独立实现，未使用任何第三方商业阅读器（包括「英阅阅读器」）的代码、界面素材或内置词库。
- `tools/build_dict.py` 只依赖 ECDICT 的 `ecdict.csv`。
