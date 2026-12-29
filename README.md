# 大老王英语阅读器 · DaLaowang English Reader

> 一个为英语原版阅读设计的 Android 离线阅读器：EPUB/TXT 阅读 · 点词查词 · 按考试等级单词透析 · 生词本复习 · AI 精讲与整句翻译。
> 适配手机、平板竖屏/横屏与大尺寸平板。

- 包名：`com.laowang.ereader`
- 当前版本：v1.0.3
- 平台：Android 8.0+（minSdk 26 / targetSdk 34）
- 技术栈：Android WebView + 原生 Java 桥（零第三方 Java 依赖，仅 AndroidX）
- 全部离线可用；AI 功能可选，需自备 OpenAI 兼容接口 Key

## 功能

### 书架
- 导入 `.epub`：解析 OPF 书名 / 作者 / 封面，按 spine 拆章，清理脚本样式，图片内联为 data URI
- 导入 `.txt`：自动识别 UTF-8 / GB18030，按 `Chapter ...` 标题或 6000 字切章
- 首次启动自动导入两本 Project Gutenberg 公版示例书（Alice in Wonderland / Sherlock Holmes）
- 封面、阅读进度百分比、删除

### 阅读
- 正文逐词拆为可点击的 `span`，点击即查
- 目录（窄屏抽屉，≥1000px 固定左栏）、上一章 / 下一章、阅读进度条
- 字号 15–30px、行距 1.4–2.2、浅色 / 护眼 / 夜间三主题
- 「透析着色」：按考试等级给正文单词标底色
- 自动记忆章节 + 滚动位置

### 查词
- 内置离线词库：**58,226 词条** + **32,607 条词形还原**（`running → run`、`went → go`、`children → child`）
- 9 类考试分级标签：高中 / CET4 / CET6 / 考研 / 专四 / 专八 / 托福 / 雅思 / GRE + 牛津核心
- 音标、释义、原句上下文、系统 TTS 发音
- 一键加入生词本（连同原句一起保存）
- AI 精讲（语境义 + 词根搭配）、整句翻译（可选）

### 单词透析
- 统计全书总词数、不同单词数
- 按「我的水平」计算超纲词数量与生词率（按词量 / 按词频两种口径）
- 等级分布条（高中 → GRE + 未收录），点击某个级别查看词表（按出现次数排序，可加入生词本）

### 生词本
- 保存单词 / 音标 / 释义 / 原句 / 来源书
- 复习卡片：显示释义 → 认识 / 模糊 / 不认识 → 间隔 1 / 2 / 4 / 7 / 15 / 30 / 60 天
- 筛选（全部 / 待复习 / 新词 / 已掌握）、搜索、删除、手动标记掌握
- 导出 Anki TSV / CSV（系统「保存到文件」）

### 设置
- 主题、字号、行距、透析着色
- AI 服务商预设：DeepSeek / Kimi / 通义千问 / 豆包（火山方舟）/ OpenAI / 自定义
- Key 仅存本机，直连接口

## 平板适配

| 宽度 | 布局 |
|---|---|
| < 768px（手机） | 单列书架；查词底部弹层；目录抽屉 |
| ≥ 768px（平板竖屏） | 书架 150px 封面列；生词本双列卡片；底部栏居中圆角 |
| ≥ 1000px（平板横屏） | 阅读三栏：左侧目录 248px + 正文 + 右侧查词栏 340px |
| ≥ 1280px（大平板） | 目录 280px / 查词 380px / 正文 780px |
| 矮横屏（高 ≤ 520px） | 顶栏收紧、底栏变横向小条 |

全站 `safe-area` 适配，横竖屏切换不重建 Activity（`configChanges` 全量处理）。

## 安装

1. 下载 [Releases](../../releases) 中的 APK，发送到平板安装（需允许「安装未知来源应用」）。
2. 首次打开自动导入 2 本示例书；右上角「＋ 导入 EPUB/TXT」可导入自己的书。
3. 需要 AI 功能：设置 → AI 讲解/翻译 → 选服务商 → 填 Key → 保存 → 测试连接。

## 构建

```bash
# 环境：JDK 17、Android SDK（platform 34、build-tools 34.0.0）、Gradle 8.9
export JAVA_HOME=/path/to/jdk17
export ANDROID_HOME=/path/to/android-sdk
gradle assembleRelease --offline
# 产物：app/build/outputs/apk/release/app-release.apk
```

> 签名配置从项目根目录的 `keystore.properties` 读取（该文件与 `.jks` 均已被 `.gitignore` 排除，不会提交）。
> 自己构建时在根目录新建 `keystore.properties`：
>
> ```
> storeFile=your-release.jks
> storePassword=******
> keyAlias=youralias
> keyPassword=******
> ```
>
> 不创建该文件也能构建（release 包将不签名）。

### 重建离线词库（可选）

词库已经内置在 `app/src/main/assets/dict.json`，一般无需重建。如需重建：

```bash
# 1. 下载 ECDICT 的 ecdict.csv（约 66MB）
#    https://github.com/skywind3000/ECDICT
# 2. 放到 toolsdata/ecdict_full.csv 后执行：
python3 tools/build_dict.py
```

`tools/build_dict.py` 的筛选规则：有考试标签 / 牛津 3000 / 柯林斯星级 ≥1 / BNC 或 FRQ 词频 ≤ 50000，输出 58,226 词条与 32,607 条词形映射。

## 项目结构

```
app/src/main/
├── AndroidManifest.xml
├── java/com/laowang/ereader/
│   ├── MainActivity.java     # WebView、JS 桥（书库/导入/导出/TTS/HTTP）、返回键
│   └── BookStore.java        # EPUB / TXT 解析、书库与封面存储
├── assets/
│   ├── index.html            # 四个主视图 + 弹层
│   ├── app.css               # 主题变量与响应式（平板三栏）样式
│   ├── app.js                # 字典、阅读器、查词、生词本、透析、设置全部逻辑
│   ├── dict.json             # 离线词库（58,226 词条 + 词形还原表）
│   └── sample/               # 两本公版示例书
└── res/                      # 图标、主题
tools/build_dict.py           # 词库构建脚本
```

## 数据与许可

- 代码：MIT License，© 2026 大老王（见 [LICENSE](LICENSE)）
- 词库：由 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT License）精简生成
- 示例书：Project Gutenberg 公版书（*Alice's Adventures in Wonderland*、*The Adventures of Sherlock Holmes*）
- 详细说明见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)

## v1.1 计划

- OPDS / WebDAV 书源
- WiFi 传书
- 网页阅读查词
- 自定义 mdx 词典
- PDF 阅读与批注
- 多设备进度同步
