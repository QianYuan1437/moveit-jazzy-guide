"""Validate the workshop sources, then generate the two static reading views."""
import ast
from html import escape
import json
from pathlib import Path
import re

import nbformat
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import PythonLexer

root = Path(__file__).resolve().parents[1] / "docs" / "notebooks"
paths = sorted(root.glob("[0-9][0-9]-*.ipynb"))
formatter = HtmlFormatter(nowrap=True)
lexer = PythonLexer()
legacy = {"01-environment": 1, "02-planning": 6, "03-collision": 9, "04-cpp": 12,
          "05-configuration": 2, "06-workspace": 14, "07-mujoco": 16}


def validate(path):
    book = nbformat.read(path, as_version=4)
    nbformat.validate(book)
    run = 0
    for cell in book.cells:
        if re.search(r"\b(study|moveit_lab)\b|\blab\.|panda\.launch\.py|%vars\b", cell.source):
            raise ValueError(f"{path}:{cell.id} remove local workshop dependencies")
        if cell.cell_type != "code":
            run = 0
            continue
        run += 1
        if run > 4:
            raise ValueError(f"{path}:{cell.id} add a hint before the next step")
        code = cell.source
        if len(code.splitlines()) != 1 or len(code) > 96 or cell.outputs or cell.execution_count is not None:
            raise ValueError(f"{path}:{cell.id} expected one short, unexecuted line")
        if code in ("%matplotlib widget", "%matplotlib inline", "%whos"):
            continue
        compile(code, str(path), "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)
        statements = ast.parse(code).body
        if len(statements) != 1 or not isinstance(statements[0], (
            ast.Import, ast.ImportFrom, ast.Assign, ast.AugAssign, ast.Assert, ast.Expr
        )):
            raise ValueError(f"{path}:{cell.id} expected one simple Python statement")
    return book


def link(path):
    return f"http://127.0.0.1:8888/lab/tree/{path.name}"


def render(index, path, book):
    info = book.metadata.guide
    title = escape(info.title)
    stage = escape(info.stage)
    steps = []
    body = []
    count = 0
    for cell in book.cells:
        if cell.cell_type == "code":
            count += 1
            code = highlight(cell.source, lexer, formatter).rstrip()
            body.append(f'<div class="cell" id="cell-{count}"><span>In [{count}]</span><pre tabindex="0"><code>{code}</code></pre></div>')
            continue
        for paragraph in cell.source.split("\n\n"):
            text = escape(paragraph)
            if text.startswith("# "):
                body.append(f"<h1>{text[2:]}</h1>")
            elif text.startswith("## "):
                heading = text[3:]
                anchor = f"step-{len(steps)+1}"
                number = "" if heading.startswith("改一个参数") else f"<small>第 {count+1} 格</small>"
                steps.append(f'<a href="#{anchor}">{heading}{number}</a>')
                body.append(f'<h2 id="{anchor}">{heading}</h2>')
            else:
                text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
                body.append(f"<p>{text}</p>")
    previous = f'<a href="./{paths[index-1].stem}.html">← 上一节</a>' if index else ""
    following = f'<a href="./{paths[index+1].stem}.html">下一节 →</a>' if index+1 < len(paths) else ""
    page = f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} · MoveIt 2 Notebook</title>
<script src="../theme.js"></script>
<link rel="stylesheet" href="../style.css">
<link rel="stylesheet" href="./notebook.css">
<script defer src="./reader.js"></script>
</head>
<body>
<header class="bar">
<a class="brand" href="../?ros=humble#notebooks"><span class="brand-icon">M</span> 练习目录</a>
<nav><a href="../?ros=humble#{info.id}">手册原理</a><button class="theme-toggle" type="button" data-theme-toggle aria-label="切换深色模式"><span></span></button></nav>
</header>
<main class="reader">
<aside class="steps">
<p class="eyebrow">{stage} / {count} 格</p>
<nav aria-label="本节步骤">{''.join(steps)}</nav>
<a class="run" href="{link(path)}" target="_blank" rel="noreferrer">本机 JupyterLab ↗</a>
<a href="./{path.name}" download>下载 .ipynb</a>
<a href="https://docs.ros.org/en/humble/p/rclpy/">rclpy 官方参考 ↗</a>
<a href="https://docs.ros.org/en/humble/p/moveit_msgs/">MoveIt 消息与服务 ↗</a>
</aside>
<article>
<p class="notice">网页预览 · 可单独复制每一行。运行和保存前请<a href="../?ros=humble#notebook-help">启动本机服务</a>。</p>
<details class="jump"><summary>本章目录 · {count} 格</summary><nav>{''.join(steps)}</nav></details>
<a id="resume-cell" hidden></a>
{chr(10).join(body)}
<label class="finish"><input type="checkbox" data-book="{path.stem}"> 已完成本节实验与自测</label>
<nav class="chapter-nav">{previous}<a href="../?ros=humble#notebooks">全部练习</a>{following}</nav>
</article></main></body></html>
"""
    path.with_suffix(".html").write_text(page, encoding="utf-8")
    keywords = sorted({word for c in book.cells for word in re.findall(r"[a-zA-Z_]\w{2,}", c.source)})
    return f"""<li data-topic="{info.id}" data-terms="{escape(' '.join(keywords))}">
<input type="checkbox" data-book="{path.stem}" aria-label="完成 {title}">
<a class="nb-title" href="./notebooks/{path.stem}.html"><b>{index:02d}</b> {title}<small>{count} 格</small></a>
<div class="nb-actions"><a href="./notebooks/{path.stem}.html">预览</a><a href="{link(path)}" target="_blank" rel="noreferrer">本机运行 ↗</a><a href="./notebooks/{path.name}" download>下载</a></div>
</li>"""


def main():
    books = [validate(path) for path in paths]
    groups = {}
    for i, (path, book) in enumerate(zip(paths, books)):
        if not path.name.startswith(f"{i:02d}-"):
            raise ValueError(f"Missing lesson {i}")
        groups.setdefault(book.metadata.guide.stage, []).append(render(i, path, book))
    sections = []
    for n, (stage, rows) in enumerate(groups.items(), 1):
        sections.append(f'<div class="nb-stage"><h3>0{n}　{escape(stage)}</h3><ol>')
        sections.extend(rows)
        sections.append("</ol></div>")
    home = root.parent / "index.html"
    before, rest = home.read_text(encoding="utf-8").split("<!-- course:start -->")
    _, after = rest.split("<!-- course:end -->")
    home.write_text(before + "<!-- course:start -->\n" + "\n".join(sections)
                    + "\n<!-- course:end -->" + after, encoding="utf-8")
    for slug, target in legacy.items():
        url = f"./{paths[target].stem}.html"
        (root / f"{slug}.html").write_text(
            f'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>新版练习</title>'
            f'<meta http-equiv="refresh" content="0; url={url}"><a href="{url}">打开新版练习</a></html>\n',
            encoding="utf-8")
    print(len(books), "notebooks,", sum(c.cell_type == "code" for b in books for c in b.cells), "commands")


if __name__ == "__main__":
    main()
