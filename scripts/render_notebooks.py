"""Build self-contained lesson pages from the trusted course sources, without cell outputs."""
from pathlib import Path
import json
import html
import re

from pygments import highlight
from pygments.lexers import PythonLexer
from pygments.formatters import HtmlFormatter

root = Path(__file__).resolve().parents[1] / "docs" / "notebooks"
paths = sorted(root.glob("[0-9][0-9]-*.ipynb"))
formatter = HtmlFormatter(nowrap=True)
lexer = PythonLexer()


def markdown(source):
    # The course uses headings, plain paragraphs and bold only. No raw HTML.
    for paragraph in source.split("\n\n"):
        tag = "h1" if paragraph.startswith("# ") else "h2" if paragraph.startswith("## ") else "p"
        text = html.escape(paragraph.lstrip("# "))
        yield f"<{tag}>" + re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text) + f"</{tag}>"


def render(index, path):
    book = json.loads(path.read_text(encoding="utf-8"))
    guide = book["metadata"]["guide"]
    title = html.escape(guide["title"])
    back = f'../?ros=humble#{guide["id"]}'
    url = f'http://127.0.0.1:8888/notebooks/{path.name}'
    parts = [f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · MoveIt 2 Notebook</title>
<script src="../theme.js"></script>
<link rel="stylesheet" href="../style.css">
<link rel="stylesheet" href="./notebook.css">
</head>
<body>
<header class="bar">
<a class="brand" href="../?ros=humble#notebooks"><span class="brand-icon">M</span> Notebook 目录</a>
<button class="theme-toggle" type="button" data-theme-toggle aria-label="切换深色模式"><span></span></button>
</header>
<main class="reader">
<nav class="chapter-nav"><a href="{back}">← 回到第 {index + 1} 章</a><span>Humble · Python 3.10</span></nav>
<div class="hero-actions">
<a class="primary" href="{url}" target="_blank" rel="noreferrer">在本机 Jupyter 运行 ↗</a>
<a href="./{path.name}" download>下载 .ipynb</a></div>
<p class="notice">这是只读预览。运行与保存需要先<a href="../?ros=humble#notebook-help">启动本机 Jupyter</a>。预览不显示个人输出。</p>"""]
    count = 0
    for cell in book["cells"]:
        source = "".join(cell["source"])
        if cell["cell_type"] == "markdown":
            parts.extend(markdown(source))
        elif cell["cell_type"] == "code":
            count += 1
            code = highlight(source, lexer, formatter)
            parts.append(f'<div class="cell"><span>In [{count}]</span><pre tabindex="0"><code>{code}</code></pre></div>')
    parts.append('<nav class="chapter-nav">')
    if index:
        parts.append(f'<a href="./{paths[index-1].stem}.html">← 上一章</a>')
    parts.append('<a href="../?ros=humble#notebooks">全部练习</a>')
    if index + 1 < len(paths):
        parts.append(f'<a href="./{paths[index+1].stem}.html">下一章 →</a>')
    parts.append('</nav></main></body></html>')
    path.with_suffix(".html").write_text("\n".join(parts) + "\n", encoding="utf-8")


for index, path in enumerate(paths):
    render(index, path)
