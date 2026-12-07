#!/usr/bin/env python3
"""Local, stdlib-only document text extractor for the study workspace.

Usage:
    python3 extract.py <file> [auto|ocr]

Always prints a single JSON object to stdout:
    {"status": "ready"|"empty"|"unavailable"|"unsupported"|"error",
     "format": "pptx"|"docx"|"xlsx"|"csv"|"pdf"|"text"|"ocr",
     "parts": [{"location": "PPT P.3", "text": "..."}],
     "error": "optional diagnostics"}

The script never writes files, never reaches the network, and never raises an
uncaught exception: missing optional PDF/OCR dependencies are reported as
"unavailable" so the caller can fall back to another parser.
"""

import csv
import json
import os
import re
import shutil
import subprocess
import sys
import zipfile
from xml.etree import ElementTree as ET

A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
S = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'

TEXT_EXTENSIONS = {'.txt', '.md', '.markdown', '.srt', '.vtt'}


def emit(status, parts=None, format='', error=''):  # noqa: A002 - JSON field name
    payload = {'status': status, 'format': format, 'parts': parts or []}
    if error:
        payload['error'] = str(error)
    sys.stdout.write(json.dumps(payload, ensure_ascii=False))
    sys.stdout.flush()
    sys.exit(0)


def natural_index(name):
    match = re.search(r'(\d+)', os.path.basename(name))
    return int(match.group(1)) if match else 0


def paragraphs(xml_bytes, namespace):
    try:
        root = ET.fromstring(xml_bytes)
    except Exception:
        return []
    lines = []
    for paragraph in root.iter(namespace + 'p'):
        line = ''.join(node.text or '' for node in paragraph.iter(namespace + 't')).strip()
        if line:
            lines.append(line)
    return lines


def chunk_lines(lines, label, size=60):
    parts = []
    for start in range(0, len(lines), size):
        window = lines[start:start + size]
        parts.append({
            'location': '%s %d-%d' % (label, start + 1, start + len(window)),
            'text': '\n'.join(window),
        })
    return parts


def chunk_text(body, label, size=4000):
    body = (body or '').replace('\r\n', '\n').replace('\r', '\n').strip()
    if not body:
        return []
    parts = []
    start = 0
    index = 1
    while start < len(body):
        window = body[start:start + size]
        if window.strip():
            parts.append({'location': '%s %d' % (label, index), 'text': window.strip()})
        start += size
        index += 1
    return parts


def extract_pptx(path):
    parts = []
    try:
        with zipfile.ZipFile(path) as archive:
            names = set(archive.namelist())
            slides = sorted(
                [name for name in names if re.match(r'^ppt/slides/slide\d+\.xml$', name)],
                key=natural_index,
            )
            notes = sorted(
                [name for name in names if re.match(r'^ppt/notesSlides/notesSlide\d+\.xml$', name)],
                key=natural_index,
            )
            notes_by_index = {}
            for name in notes:
                try:
                    lines = paragraphs(archive.read(name), A)
                except Exception:
                    continue
                lines = [
                    line for line in lines
                    if not re.fullmatch(r'\d{1,3}', line)
                    and '单击此处编辑' not in line
                    and 'Click to edit' not in line
                ]
                if lines:
                    notes_by_index[natural_index(name)] = lines
            for page, name in enumerate(slides, start=1):
                try:
                    lines = paragraphs(archive.read(name), A)
                except Exception:
                    lines = []
                if lines:
                    parts.append({'location': 'PPT P.%d' % page, 'text': '\n'.join(lines)})
                note_lines = notes_by_index.get(page) or notes_by_index.get(natural_index(name))
                if note_lines:
                    parts.append({'location': 'PPT P.%d 备注' % page, 'text': '\n'.join(note_lines)})
    except Exception as error:
        return {'status': 'error', 'error': str(error), 'parts': []}
    if not parts:
        return {'status': 'empty', 'error': '演示文稿中未找到文本', 'parts': []}
    return {'status': 'ready', 'format': 'pptx', 'parts': parts}


def extract_docx(path):
    try:
        with zipfile.ZipFile(path) as archive:
            lines = paragraphs(archive.read('word/document.xml'), W)
    except Exception as error:
        return {'status': 'error', 'error': str(error), 'parts': []}
    if not lines:
        return {'status': 'empty', 'error': '文档中未找到文本', 'parts': []}
    return {'status': 'ready', 'format': 'docx', 'parts': chunk_lines(lines, 'DOCX 段落')}


def extract_xlsx(path):
    parts = []
    try:
        with zipfile.ZipFile(path) as archive:
            names = archive.namelist()
            shared = []
            if 'xl/sharedStrings.xml' in names:
                root = ET.fromstring(archive.read('xl/sharedStrings.xml'))
                for item in root.iter(S + 'si'):
                    shared.append(''.join(node.text or '' for node in item.iter(S + 't')))
            sheets = sorted(
                [name for name in names if re.match(r'^xl/worksheets/sheet\d+\.xml$', name)],
                key=natural_index,
            )
            for index, sheet in enumerate(sheets, start=1):
                root = ET.fromstring(archive.read(sheet))
                lines = []
                for row in root.iter(S + 'row'):
                    values = []
                    for cell in row.iter(S + 'c'):
                        ref = cell.get('r') or ''
                        cell_type = cell.get('t') or ''
                        value = None
                        if cell_type == 'inlineStr':
                            value = ''.join(node.text or '' for node in cell.iter(S + 't'))
                        else:
                            node = cell.find(S + 'v')
                            if node is not None and node.text is not None:
                                if cell_type == 's':
                                    try:
                                        value = shared[int(node.text)]
                                    except Exception:
                                        value = node.text
                                elif cell_type == 'b':
                                    value = 'TRUE' if node.text == '1' else 'FALSE'
                                else:
                                    value = node.text
                        if value is not None and str(value).strip():
                            values.append('%s=%s' % (ref, str(value).strip()))
                    if values:
                        lines.append(' | '.join(values))
                if lines:
                    parts.append({'location': 'Sheet %d' % index, 'text': '\n'.join(lines)})
    except Exception as error:
        return {'status': 'error', 'error': str(error), 'parts': []}
    if not parts:
        return {'status': 'empty', 'error': '表格中未找到文本', 'parts': []}
    return {'status': 'ready', 'format': 'xlsx', 'parts': parts}


def extract_csv(path):
    rows = []
    try:
        with open(path, 'r', encoding='utf-8-sig', errors='replace', newline='') as handle:
            for row in csv.reader(handle):
                if any(str(cell).strip() for cell in row):
                    rows.append(' | '.join(str(cell).strip() for cell in row))
    except Exception as error:
        return {'status': 'error', 'error': str(error), 'parts': []}
    if not rows:
        return {'status': 'empty', 'error': 'CSV 为空', 'parts': []}
    return {'status': 'ready', 'format': 'csv', 'parts': chunk_lines(rows, 'CSV 行', 200)}


def extract_pdf(path):
    reader_class = None
    try:
        from pypdf import PdfReader as reader_class  # noqa: N813
    except Exception:
        try:
            from PyPDF2 import PdfReader as reader_class  # noqa: N813
        except Exception:
            return {
                'status': 'unavailable',
                'error': '未安装 pypdf，PDF 文本提取不可用',
                'parts': [],
            }
    parts = []
    try:
        reader = reader_class(path)
        for index, page in enumerate(reader.pages, start=1):
            try:
                text = (page.extract_text() or '').strip()
            except Exception:
                text = ''
            if text:
                parts.append({'location': 'PDF P.%d' % index, 'text': text})
    except Exception as error:
        return {'status': 'error', 'error': str(error), 'parts': []}
    if not parts:
        return {'status': 'empty', 'error': 'PDF 无可提取文本（可能为扫描件）', 'parts': []}
    return {'status': 'ready', 'format': 'pdf', 'parts': parts}


def extract_text(path, extension):
    try:
        with open(path, 'r', encoding='utf-8-sig', errors='replace') as handle:
            body = handle.read()
    except Exception as error:
        return {'status': 'error', 'error': str(error), 'parts': []}
    if extension in ('.srt', '.vtt'):
        lines = []
        for line in body.replace('\r\n', '\n').split('\n'):
            stripped = line.strip()
            if not stripped:
                continue
            if stripped.isdigit():
                continue
            if '-->' in stripped:
                continue
            if stripped.upper() == 'WEBVTT':
                continue
            lines.append(stripped)
        parts = chunk_lines(lines, '字幕行', 120)
    else:
        parts = chunk_text(body, '文本')
    if not parts:
        return {'status': 'empty', 'error': '文本为空', 'parts': []}
    return {'status': 'ready', 'format': 'text', 'parts': parts}


def extract_ocr(path, extension):
    if extension not in ('.png', '.jpg', '.jpeg', '.webp'):
        return {
            'status': 'unavailable',
            'error': '本地 OCR 仅支持图片；扫描版 PDF 请启用视觉模型解析器',
            'parts': [],
        }
    executable = shutil.which('tesseract')
    if not executable:
        return {'status': 'unavailable', 'error': '未安装 tesseract，本地 OCR 不可用', 'parts': []}
    try:
        process = subprocess.run(
            [executable, path, 'stdout', '-l', 'chi_sim+eng'],
            capture_output=True,
            text=True,
            timeout=240,
        )
    except Exception as error:
        return {'status': 'error', 'error': str(error), 'parts': []}
    body = (process.stdout or '').strip()
    if not body:
        return {
            'status': 'empty',
            'error': (process.stderr or '').strip() or 'OCR 未识别到文字',
            'parts': [],
        }
    return {'status': 'ready', 'format': 'ocr', 'parts': [{'location': 'OCR', 'text': body}]}


def main(argv):
    if len(argv) < 2:
        emit('error', error='缺少文件路径')
    path = argv[1]
    mode = argv[2].strip().lower() if len(argv) > 2 else 'auto'
    if not os.path.isfile(path):
        emit('error', error='文件不存在：%s' % path)
    extension = os.path.splitext(path)[1].lower()

    if mode == 'ocr':
        emit(**extract_ocr(path, extension))
    if extension == '.pptx':
        emit(**extract_pptx(path))
    if extension == '.docx':
        emit(**extract_docx(path))
    if extension == '.xlsx':
        emit(**extract_xlsx(path))
    if extension == '.csv':
        emit(**extract_csv(path))
    if extension == '.pdf':
        emit(**extract_pdf(path))
    if extension in TEXT_EXTENSIONS:
        emit(**extract_text(path, extension))
    emit('unsupported', error='不支持的文件类型：%s' % (extension or '无扩展名'))


if __name__ == '__main__':
    try:
        main(sys.argv)
    except SystemExit:
        raise
    except Exception as error:  # pragma: no cover - defensive final guard
        emit('error', error=str(error))
