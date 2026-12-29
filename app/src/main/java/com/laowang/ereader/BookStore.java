package com.laowang.ereader;

import android.content.Context;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * 书库：EPUB / TXT 导入解析、书架列表、章节读取、封面读取。
 * 每本书存为一个 JSON 文件 files/books/<id>.json
 */
public class BookStore {

    private static final Pattern P_TAG = Pattern.compile("<[^>]+>");
    private static final Pattern P_SCRIPT = Pattern.compile("(?is)<script[^>]*>.*?</script>");
    private static final Pattern P_STYLE = Pattern.compile("(?is)<style[^>]*>.*?</style>");
    private static final Pattern P_NOSCRIPT = Pattern.compile("(?is)<noscript[^>]*>.*?</noscript>");
    private static final Pattern P_HEAD = Pattern.compile("(?is)<head[^>]*>.*?</head>");
    private static final Pattern P_ONATTR = Pattern.compile("(?i)\\son[a-z]+\\s*=\\s*(\"[^\"]*\"|'[^']*')");
    private static final Pattern P_LINKMETA = Pattern.compile("(?is)<(link|meta|iframe|base)[^>]*>");
    private static final Pattern P_IMG = Pattern.compile("(?is)<img\\b[^>]*>");
    private static final Pattern P_SVGIMAGE = Pattern.compile("(?is)<image\\b[^>]*>");

    public static File booksDir(Context c) {
        File d = new File(c.getFilesDir(), "books");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    public static File coversDir(Context c) {
        File d = new File(c.getFilesDir(), "covers");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    // ------------------------------------------------------------------ 书架

    public static JSONArray listBooks(Context c) {
        JSONArray arr = new JSONArray();
        File[] files = booksDir(c).listFiles();
        if (files == null) return arr;
        List<JSONObject> metas = new ArrayList<>();
        for (File f : files) {
            if (!f.getName().endsWith(".json")) continue;
            try {
                JSONObject book = new JSONObject(readFileText(f));
                metas.add(toMeta(book));
            } catch (Exception ignored) {
            }
        }
        Collections.sort(metas, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                return Long.compare(b.optLong("added"), a.optLong("added"));
            }
        });
        for (JSONObject m : metas) arr.put(m);
        return arr;
    }

    private static JSONObject toMeta(JSONObject book) {
        JSONObject m = new JSONObject();
        try {
            m.put("id", book.optString("id"));
            m.put("title", book.optString("title"));
            m.put("author", book.optString("author"));
            m.put("added", book.optLong("added"));
            m.put("hasCover", book.optBoolean("hasCover"));
            JSONArray chs = book.optJSONArray("chapters");
            JSONArray ts = new JSONArray();
            if (chs != null) {
                for (int i = 0; i < chs.length(); i++) {
                    JSONObject ch = chs.optJSONObject(i);
                    ts.put(ch == null ? ("第 " + (i + 1) + " 章") : ch.optString("title"));
                }
            }
            m.put("chapterTitles", ts);
            m.put("chapterCount", chs == null ? 0 : chs.length());
        } catch (Exception ignored) {
        }
        return m;
    }

    public static JSONObject getBook(Context c, String id) {
        File f = new File(booksDir(c), safeId(id) + ".json");
        if (!f.exists()) return null;
        try {
            return new JSONObject(readFileText(f));
        } catch (Exception e) {
            return null;
        }
    }

    public static String getChapter(Context c, String id, int index) {
        JSONObject book = getBook(c, id);
        if (book == null) return "";
        JSONArray chs = book.optJSONArray("chapters");
        if (chs == null || index < 0 || index >= chs.length()) return "";
        JSONObject ch = chs.optJSONObject(index);
        return ch == null ? "" : ch.optString("html");
    }

    /** 整本书纯文本（用于单词透析）：每章 "标题\n正文\n\n" */
    public static String getBookText(Context c, String id) {
        JSONObject book = getBook(c, id);
        if (book == null) return "";
        StringBuilder sb = new StringBuilder();
        JSONArray chs = book.optJSONArray("chapters");
        if (chs != null) {
            for (int i = 0; i < chs.length(); i++) {
                JSONObject ch = chs.optJSONObject(i);
                if (ch == null) continue;
                sb.append("## ").append(ch.optString("title")).append("\n");
                sb.append(htmlToText(ch.optString("html"))).append("\n\n");
            }
        }
        return sb.toString();
    }

    /**
     * 正文内链接跳转：先按锚点（id/name）在全书查找章节，再按原始文件名匹配。
     * @return 章节下标，找不到返回 -1
     */
    public static int findLinkTarget(Context c, String id, String file, String anchor) {
        JSONObject book = getBook(c, id);
        if (book == null) return -1;
        JSONArray chs = book.optJSONArray("chapters");
        if (chs == null) return -1;
        if (anchor != null && !anchor.isEmpty()) {
            String a1 = "id=\"" + anchor + "\"";
            String a2 = "id='" + anchor + "'";
            String a3 = "name=\"" + anchor + "\"";
            String a4 = "name='" + anchor + "'";
            for (int i = 0; i < chs.length(); i++) {
                JSONObject ch = chs.optJSONObject(i);
                if (ch == null) continue;
                String html = ch.optString("html");
                if (html.contains(a1) || html.contains(a2) || html.contains(a3) || html.contains(a4)) return i;
            }
        }
        if (file != null && !file.isEmpty()) {
            String base = file;
            int p = base.lastIndexOf('/');
            if (p >= 0) base = base.substring(p + 1);
            for (int i = 0; i < chs.length(); i++) {
                JSONObject ch = chs.optJSONObject(i);
                if (ch == null) continue;
                String src = ch.optString("src");
                if (src.isEmpty()) continue;
                int q = src.lastIndexOf('/');
                String sBase = q >= 0 ? src.substring(q + 1) : src;
                if (sBase.equalsIgnoreCase(base) || src.equalsIgnoreCase(file)) return i;
            }
        }
        return -1;
    }

    public static String getCoverDataUrl(Context c, String id) {
        File f = new File(coversDir(c), safeId(id) + ".jpg");
        if (!f.exists()) return "";
        try {
            byte[] b = readAll(new FileInputStream(f));
            return "data:image/jpeg;base64," + Base64.encodeToString(b, Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        }
    }

    public static boolean deleteBook(Context c, String id) {
        File f = new File(booksDir(c), safeId(id) + ".json");
        boolean ok = f.delete();
        File cov = new File(coversDir(c), safeId(id) + ".jpg");
        if (cov.exists()) cov.delete();
        return ok;
    }

    private static String safeId(String id) {
        if (id == null) return "";
        return id.replaceAll("[^a-zA-Z0-9_-]", "");
    }

    // ------------------------------------------------------------------ 导入

    public static JSONObject importFile(Context c, File src, String displayName) throws Exception {
        JSONObject book;
        if (displayName != null && displayName.toLowerCase(Locale.US).endsWith(".txt")) {
            book = parseTxt(src, displayName);
        } else {
            book = parseEpub(src, displayName);
        }
        String id = Long.toString(System.currentTimeMillis(), 36) + Integer.toString(new Random().nextInt(1296), 36);
        book.put("id", id);
        book.put("added", System.currentTimeMillis());

        byte[] cover = null;
        if (book.has("__cover")) {
            cover = (byte[]) book.remove("__cover");
        }
        boolean hasCover = false;
        if (cover != null && cover.length > 0) {
            try {
                FileOutputStream fo = new FileOutputStream(new File(coversDir(c), id + ".jpg"));
                fo.write(cover);
                fo.close();
                hasCover = true;
            } catch (Exception ignored) {
            }
        }
        book.put("hasCover", hasCover);

        File out = new File(booksDir(c), id + ".json");
        writeFileText(out, book.toString());
        return toMeta(book);
    }

    // ------------------------------------------------------------------ EPUB 解析

    private static JSONObject parseEpub(File file, String displayName) throws Exception {
        ZipFile zf = new ZipFile(file);
        try {
            String container = readZip(zf, "META-INF/container.xml");
            if (container == null) throw new IOException("不是有效的 EPUB（缺少 container.xml）");
            String opfPath = reg(container, "full-path\\s*=\\s*[\"']([^\"']+)[\"']", 1);
            if (opfPath == null) throw new IOException("EPUB 缺少 OPF 路径");
            String opf = readZip(zf, opfPath);
            if (opf == null) throw new IOException("读取 OPF 失败");
            String baseDir = "";
            int slash = opfPath.lastIndexOf('/');
            if (slash > 0) baseDir = opfPath.substring(0, slash);

            String title = cleanText(reg(opf, "<dc:title[^>]*>(.*?)</dc:title>", 1));
            String author = cleanText(reg(opf, "<dc:creator[^>]*>(.*?)</dc:creator>", 1));
            if (title == null || title.isEmpty()) {
                title = displayName == null ? "未命名" : displayName.replaceAll("(?i)\\.epub$", "");
            }
            if (author == null) author = "";

            // manifest
            Map<String, String[]> manifest = new HashMap<>(); // id -> [href, mediaType, props]
            String manifestXml = reg(opf, "(?is)<manifest[^>]*>(.*?)</manifest>", 1);
            if (manifestXml != null) {
                Matcher m = Pattern.compile("(?is)<item\\b[^>]*>").matcher(manifestXml);
                while (m.find()) {
                    String tag = m.group();
                    String id = attr(tag, "id");
                    String href = attr(tag, "href");
                    String mt = attr(tag, "media-type");
                    String props = attr(tag, "properties");
                    if (id != null && href != null) {
                        manifest.put(id, new String[]{href, mt == null ? "" : mt, props == null ? "" : props});
                    }
                }
            }

            // cover
            byte[] cover = null;
            String coverHref = null;
            for (Map.Entry<String, String[]> en : manifest.entrySet()) {
                String[] v = en.getValue();
                if (v[2] != null && v[2].contains("cover-image")) {
                    coverHref = v[0];
                    break;
                }
            }
            if (coverHref == null) {
                String metaCover = reg(opf, "<meta[^>]*name\\s*=\\s*[\"']cover[\"'][^>]*>", 0);
                if (metaCover != null) {
                    String cid = attr(metaCover, "content");
                    String[] v = manifest.get(cid);
                    if (v != null) coverHref = v[0];
                }
            }
            if (coverHref == null) {
                for (Map.Entry<String, String[]> en : manifest.entrySet()) {
                    String[] v = en.getValue();
                    if (v[1] != null && v[1].startsWith("image/") && en.getKey().toLowerCase(Locale.US).contains("cover")) {
                        coverHref = v[0];
                        break;
                    }
                }
            }
            if (coverHref != null) {
                try {
                    cover = readZipBytes(zf, resolvePath(baseDir, coverHref));
                } catch (Exception ignored) {
                }
            }

            // spine
            List<String> spineIds = new ArrayList<>();
            String spineXml = reg(opf, "(?is)<spine[^>]*>(.*?)</spine>", 1);
            if (spineXml != null) {
                Matcher m = Pattern.compile("(?is)<itemref\\b[^>]*>").matcher(spineXml);
                while (m.find()) {
                    String idref = attr(m.group(), "idref");
                    if (idref != null) spineIds.add(idref);
                }
            }

            JSONArray chapters = new JSONArray();
            int count = 0;
            for (String idref : spineIds) {
                String[] item = manifest.get(idref);
                if (item == null) continue;
                String href = item[0];
                String mt = item[1] == null ? "" : item[1].toLowerCase(Locale.US);
                if (!(mt.contains("html") || mt.isEmpty() || href.toLowerCase(Locale.US).endsWith(".htm") || href.toLowerCase(Locale.US).endsWith(".html") || href.toLowerCase(Locale.US).endsWith(".xhtml"))) {
                    continue;
                }
                String path = resolvePath(baseDir, href);
                String raw = readZip(zf, path);
                if (raw == null) continue;
                String body = reg(raw, "(?is)<body[^>]*>(.*)</body>", 1);
                String html = cleanHtml(body != null ? body : raw, zf, path, baseDir);
                String text = stripTags(html).replace('\u00a0', ' ').trim();
                if (text.length() < 2 && !html.contains("<img")) continue;
                count++;

                String chTitle = null;
                Matcher hm = Pattern.compile("(?is)<h[1-3][^>]*>(.*?)</h[1-3]>").matcher(html);
                if (hm.find()) chTitle = cleanText(hm.group(1));
                if (chTitle == null || chTitle.isEmpty() || chTitle.length() > 80) {
                    chTitle = cleanText(reg(raw, "(?is)<title[^>]*>(.*?)</title>", 1));
                }
                if (chTitle == null || chTitle.isEmpty() || chTitle.length() > 80) {
                    chTitle = "第 " + count + " 章";
                }
                JSONObject ch = new JSONObject();
                ch.put("title", chTitle);
                ch.put("src", href);
                ch.put("html", html);
                chapters.put(ch);
            }
            if (chapters.length() == 0) throw new IOException("EPUB 中没有可显示的章节");

            JSONObject book = new JSONObject();
            book.put("title", title);
            book.put("author", author);
            book.put("chapters", chapters);
            if (cover != null) book.put("__cover", cover);
            return book;
        } finally {
            try {
                zf.close();
            } catch (Exception ignored) {
            }
        }
    }

    private static String cleanHtml(String html, ZipFile zf, String chapterPath, String opfBase) {
        String s = html;
        s = P_SCRIPT.matcher(s).replaceAll("");
        s = P_STYLE.matcher(s).replaceAll("");
        s = P_NOSCRIPT.matcher(s).replaceAll("");
        s = P_ONATTR.matcher(s).replaceAll("");
        s = P_LINKMETA.matcher(s).replaceAll("");

        // 图片内联为 data URI（限制大小），否则删掉
        String chDir = "";
        int slash = chapterPath.lastIndexOf('/');
        if (slash > 0) chDir = chapterPath.substring(0, slash);
        StringBuffer sb = new StringBuffer();
        Matcher im = P_IMG.matcher(s);
        while (im.find()) {
            String tag = im.group();
            String src = attr(tag, "src");
            String repl = "";
            if (src != null && !src.startsWith("http") && !src.startsWith("data:")) {
                try {
                    String p = resolvePath(chDir, src);
                    byte[] data = readZipBytes(zf, p);
                    if (data != null && data.length > 0 && data.length <= 350 * 1024) {
                        String mime = guessMime(p);
                        repl = "<img src=\"data:" + mime + ";base64," + Base64.encodeToString(data, Base64.NO_WRAP) + "\" alt=\"\"/>";
                    }
                } catch (Exception ignored) {
                }
            }
            im.appendReplacement(sb, Matcher.quoteReplacement(repl));
        }
        im.appendTail(sb);
        s = sb.toString();
        s = P_SVGIMAGE.matcher(s).replaceAll("");
        return s;
    }

    private static String guessMime(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".gif")) return "image/gif";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".svg")) return "image/svg+xml";
        return "image/jpeg";
    }

    // ------------------------------------------------------------------ TXT 解析

    private static JSONObject parseTxt(File file, String displayName) throws Exception {
        byte[] bytes = readAll(new FileInputStream(file));
        String text = decodeText(bytes);
        text = text.replace("\r\n", "\n").replace("\r", "\n");
        String title = displayName == null ? "未命名" : displayName.replaceAll("(?i)\\.txt$", "");

        JSONArray chapters = new JSONArray();
        Pattern chapterPat = Pattern.compile("(?m)^\\s*(Chapter\\s+[0-9IVXLC]+\\b.*|CHAPTER\\s+[A-Z0-9IVXLC]+\\b.*|第\\s*[0-9一二三四五六七八九十百零]+\\s*[章节回].*)$");
        Matcher m = chapterPat.matcher(text);
        List<int[]> marks = new ArrayList<>();
        while (m.find()) marks.add(new int[]{m.start(), m.end()});

        if (marks.size() >= 2) {
            // preface
            String preface = text.substring(0, marks.get(0)[0]).trim();
            if (preface.length() > 40) {
                addTxtChapter(chapters, "前言", preface);
            }
            for (int i = 0; i < marks.size(); i++) {
                int start = marks.get(i)[1];
                int end = (i + 1 < marks.size()) ? marks.get(i + 1)[0] : text.length();
                String ct = text.substring(marks.get(i)[0], marks.get(i)[1]).trim();
                addTxtChapter(chapters, ct, text.substring(start, end).trim());
            }
        } else {
            int chunk = 6000;
            int idx = 0;
            int i = 0;
            while (i < text.length()) {
                int end = Math.min(text.length(), i + chunk);
                if (end < text.length()) {
                    int nl = text.lastIndexOf('\n', end);
                    if (nl > i + chunk / 2) end = nl;
                }
                String part = text.substring(i, end).trim();
                if (!part.isEmpty()) {
                    idx++;
                    addTxtChapter(chapters, "第 " + idx + " 节", part);
                }
                i = end;
            }
        }
        if (chapters.length() == 0) throw new IOException("TXT 文件是空的");
        JSONObject book = new JSONObject();
        book.put("title", title);
        book.put("author", "");
        book.put("chapters", chapters);
        return book;
    }

    private static void addTxtChapter(JSONArray chapters, String title, String body) throws Exception {
        StringBuilder sb = new StringBuilder();
        for (String para : body.split("\n")) {
            String p = para.trim();
            if (p.isEmpty()) continue;
            sb.append("<p>").append(escapeHtml(p)).append("</p>\n");
        }
        if (sb.length() == 0) return;
        JSONObject ch = new JSONObject();
        ch.put("title", title);
        ch.put("html", sb.toString());
        chapters.put(ch);
    }

    private static String decodeText(byte[] bytes) {
        try {
            return StandardCharsets.UTF_8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT)
                    .decode(ByteBuffer.wrap(bytes)).toString();
        } catch (CharacterCodingException e) {
            try {
                return Charset.forName("GB18030").newDecoder()
                        .onMalformedInput(CodingErrorAction.REPLACE)
                        .decode(ByteBuffer.wrap(bytes)).toString();
            } catch (Exception ex) {
                return new String(bytes, StandardCharsets.UTF_8);
            }
        }
    }

    // ------------------------------------------------------------------ 工具

    private static String readZip(ZipFile zf, String path) {
        byte[] b = readZipBytes(zf, path);
        if (b == null) return null;
        return new String(b, StandardCharsets.UTF_8);
    }

    private static byte[] readZipBytes(ZipFile zf, String path) {
        try {
            ZipEntry e = zf.getEntry(path);
            if (e == null) {
                // 有些包 entry 名带 ./ 或大小写不一致，做一次宽松匹配
                java.util.Enumeration<? extends ZipEntry> en = zf.entries();
                String target = path.toLowerCase(Locale.US);
                while (en.hasMoreElements()) {
                    ZipEntry x = en.nextElement();
                    String n = x.getName().toLowerCase(Locale.US);
                    if (n.equals(target) || n.equals("./" + target)) {
                        e = x;
                        break;
                    }
                }
            }
            if (e == null || e.isDirectory()) return null;
            InputStream in = zf.getInputStream(e);
            try {
                return readAll(in);
            } finally {
                in.close();
            }
        } catch (Exception e) {
            return null;
        }
    }

    private static String resolvePath(String baseDir, String href) {
        String h = href;
        try {
            h = java.net.URLDecoder.decode(h.replace("+", "%2B"), "UTF-8");
        } catch (Exception ignored) {
        }
        int hash = h.indexOf('#');
        if (hash >= 0) h = h.substring(0, hash);
        int q = h.indexOf('?');
        if (q >= 0) h = h.substring(0, q);
        if (h.startsWith("/")) h = h.substring(1);
        String joined = (baseDir == null || baseDir.isEmpty()) ? h : baseDir + "/" + h;
        String[] parts = joined.split("/");
        Deque<String> st = new ArrayDeque<>();
        for (String p : parts) {
            if (p.isEmpty() || p.equals(".")) continue;
            if (p.equals("..")) {
                if (!st.isEmpty()) st.removeLast();
            } else {
                st.addLast(p);
            }
        }
        return String.join("/", st);
    }

    private static String attr(String tag, String name) {
        Matcher m = Pattern.compile("(?i)\\b" + Pattern.quote(name) + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)')").matcher(tag);
        if (m.find()) {
            return m.group(2) != null ? m.group(2) : m.group(3);
        }
        return null;
    }

    private static String reg(String s, String re, int group) {
        if (s == null) return null;
        Matcher m = Pattern.compile(re).matcher(s);
        if (m.find()) return m.groupCount() >= group ? m.group(group) : m.group();
        return null;
    }

    private static String cleanText(String s) {
        if (s == null) return "";
        String t = P_TAG.matcher(s).replaceAll("");
        t = unescapeHtml(t);
        return t.replace('\u00a0', ' ').replaceAll("\\s+", " ").trim();
    }

    public static String htmlToText(String html) {
        if (html == null) return "";
        String s = html.replaceAll("(?i)<br\\s*/?>", "\n");
        s = s.replaceAll("(?i)</(p|div|h[1-6]|li|tr)>", "\n");
        s = s.replaceAll("(?i)<img[^>]*>", " ");
        s = P_TAG.matcher(s).replaceAll(" ");
        return unescapeHtml(s).replace('\u00a0', ' ');
    }

    private static String stripTags(String html) {
        if (html == null) return "";
        return P_TAG.matcher(html).replaceAll(" ");
    }

    private static String escapeHtml(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    public static String unescapeHtml(String s) {
        if (s == null) return "";
        String t = s;
        t = t.replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">")
                .replace("&quot;", "\"").replace("&apos;", "'").replace("&#39;", "'").replace("&#x27;", "'")
                .replace("&mdash;", "—").replace("&ndash;", "–").replace("&hellip;", "…")
                .replace("&ldquo;", "“").replace("&rdquo;", "”").replace("&lsquo;", "‘").replace("&rsquo;", "’");
        Matcher m = Pattern.compile("&#x([0-9a-fA-F]+);").matcher(t);
        StringBuffer sb = new StringBuffer();
        while (m.find()) {
            try {
                int cp = Integer.parseInt(m.group(1), 16);
                m.appendReplacement(sb, Matcher.quoteReplacement(new String(Character.toChars(cp))));
            } catch (Exception e) {
                m.appendReplacement(sb, "");
            }
        }
        m.appendTail(sb);
        t = sb.toString();
        Matcher m2 = Pattern.compile("&#([0-9]+);").matcher(t);
        StringBuffer sb2 = new StringBuffer();
        while (m2.find()) {
            try {
                int cp = Integer.parseInt(m2.group(1));
                m2.appendReplacement(sb2, Matcher.quoteReplacement(new String(Character.toChars(cp))));
            } catch (Exception e) {
                m2.appendReplacement(sb2, "");
            }
        }
        m2.appendTail(sb2);
        return sb2.toString();
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return bos.toByteArray();
    }

    private static String readFileText(File f) throws IOException {
        FileInputStream in = new FileInputStream(f);
        try {
            return new String(readAll(in), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }

    private static void writeFileText(File f, String text) throws IOException {
        FileOutputStream out = new FileOutputStream(f);
        try {
            out.write(text.getBytes(StandardCharsets.UTF_8));
        } finally {
            out.close();
        }
    }
}