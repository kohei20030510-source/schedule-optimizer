"""全51本の動作例をChromiumで確認し、主要3本の保存データと印刷内容も検査する。"""

import argparse
import json
import os
import shutil
import subprocess
import tempfile
import threading
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def local_site():
    handler = partial(QuietHandler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/"
        finally:
            server.shutdown()
            thread.join()


def check(page, folder):
    def button(name):
        return page.get_by_role("button", name=name, exact=True).first

    def click(name):
        button(name).click()

    def download(name):
        with page.expect_download() as item:
            click(name)
        return item.value.path().read_text(encoding="utf-8-sig")

    def restore(name, data):
        with page.expect_file_chooser() as picker:
            click(name)
        picker.value.set_files({"name": "data.json", "mimeType": "application/json", "buffer": data.encode()})

    def print_text():
        path = folder / "print.pdf"
        page.pdf(path=path, prefer_css_page_size=True)
        return subprocess.check_output(["pdftotext", "-enc", "UTF-8", str(path), "-"]).decode()

    def open_tool(name):
        page.locator(f'#featured a[href="#{name}"]').click()
        page.locator(f"#studio.{name}").wait_for()

    expect(page.locator("#featured .card")).to_have_count(3)
    open_tool("meetings")
    original = download("保存")
    assert download("カレンダー用ICS").count("BEGIN:VEVENT") == 9
    assert "A02" in download("予定表CSV")
    click("固定・再調整")
    menu = page.locator(".meeting-output select").first
    menu.select_option("S1")
    click("割り当てを固定して再計算")
    expect(page.locator("#studio .warning")).to_contain_text("重複")
    menu.select_option("S2")
    click("割り当てを固定して再計算")
    assert "A01" in json.loads(download("保存"))["data"]["locked"]
    click("元に戻す")
    assert download("保存") == original
    click("やり直す")
    restore("読込", original)
    expect(button("元に戻す")).to_be_disabled()
    assert download("保存") == original
    click("面談枠・申込を編集")
    click("面談枠に追加")
    click("割り当てを再計算")
    assert len(json.loads(download("保存"))["data"]["slots"]) == 16
    click("個別連絡")
    expect(button("文面をコピー")).to_be_disabled()
    menu.select_option("A02")
    click("文面をコピー")
    page.wait_for_function("async () => (await navigator.clipboard.readText()).includes('三者面談')")
    text = print_text()
    assert "R1" in text and all(f"A{i:02}" not in text for i in range(1, 11))
    assert download("個別の予定を保存").count("BEGIN:VEVENT") == 1
    click("元に戻す")
    click("個別連絡")
    expect(button("文面をコピー")).to_be_disabled()
    click("やり直す")
    click("面談枠・申込を編集")
    slots = page.locator("#studio textarea").first
    before = slots.input_value()
    slots.fill(before.replace("S1 2027-02-01", "S1 2027-02-03"))
    click("割り当てを再計算")
    expect(page.locator("#studio .warning:visible")).to_contain_text("固定済み")
    slots.fill("\n".join(before.splitlines()[1:]))
    page.locator("#studio input[type=date]").fill("2027-02-03")
    click("面談枠に追加")
    assert not any(line.startswith("S1 ") for line in slots.input_value().splitlines())
    click("新しい面談を作る")
    click("面談枠に追加")
    page.locator("#studio textarea").nth(1).fill("X1 S1 S2")
    click("割り当てを再計算")
    expect(button("元に戻す")).to_be_disabled()
    click("変更点（0）")
    expect(page.locator("#studio")).not_to_contain_text("A02")

    page.locator("#back").click()
    open_tool("analysis")
    saved = download("全員分のJSON保存")
    click("S01の復習レポート")
    text = print_text()
    assert "S01" in text and all(f"S{i:02}" not in text for i in range(2, 13))
    assert "S02" not in download("CSV保存")
    restore("JSON読込", saved)
    expect(page.locator(".report-select")).to_have_value("")
    assert download("全員分のJSON保存") == saved
    click("データを編集")
    page.locator("#studio textarea").first.fill("計算,A,10\n応用,B,30")
    page.locator("#studio textarea").nth(1).fill("X1,A,A\nX2,A,B")
    click("集計する")
    expect(page.locator(".report-pages .metrics dd").first).to_have_text("25.0")

    page.locator("#back").click()
    open_tool("paper")
    config = download("設定を保存")
    click("＋ 大問を追加")
    assert download("設定を保存") != config
    restore("設定を読込", config)
    expect(page.locator("#notice")).to_contain_text("読み込みました")
    assert download("設定を保存") == config
    click("両方")
    text = print_text()
    assert len(text.strip().split("\f")) >= 2 and "解答" in text
    click("採点")
    click("正解")
    score = page.locator(".pp-grade-row input").nth(1)
    score.fill("3")
    score.blur()
    expect(page.locator(".pp-grade-status")).to_contain_text("8 / 30")
    assert "得点" in download("採点結果をCSV保存")

    page.locator("#back").click()
    open_tool("meetings")
    assert len(json.loads(download("保存"))["data"]["slots"]) == 6
    page.locator("#help").click()
    click("このタブの作業内容を消去")
    open_tool("meetings")
    assert download("保存") == original
    assert not page.evaluate('Object.keys(localStorage).some(key => key !== "manabi-favorites-v1")')


def check_examples(page):
    links = page.locator("#cards .card a")
    expect(links).to_have_count(48)
    for tool_id in links.evaluate_all("links => links.map(link => link.hash)"):
        page.locator(f'#cards a[href="{tool_id}"]').click()
        expect(page.locator("#result")).to_be_visible()
        expect(page.locator("#error")).to_be_hidden()
        page.locator("#run").click()
        expect(page.locator("#copy")).to_be_visible()
        assert page.locator("#result").inner_text().strip(), tool_id
        page.locator("#back").click()
        expect(page.locator("#catalog")).to_be_visible()


def exercise(browser, folder, url, file):
    errors = []

    def local_only(route):
        if route.request.url.startswith(url):
            route.continue_()
        else:
            errors.append("外部通信を検出しました")
            route.abort()

    with browser.new_context(
        locale="ja-JP", viewport={"width": 1300, "height": 940},
        permissions=["clipboard-read", "clipboard-write"], service_workers="block",
    ) as context:
        context.route("**/*", local_only)
        context.set_default_timeout(6000)
        page = context.new_page()
        page.on("dialog", lambda dialog: dialog.accept())
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        page.goto(url + file)
        if file.startswith("dist/"):
            context.set_offline(True)
        check_examples(page)
        check(page, folder)
        assert not errors, errors
        print(f"{file} の全51本を確認しました。")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chromium", default=os.environ.get("CHROMIUM_PATH"),
                        help="Chromiumの実行ファイル。省略時はPlaywright標準のChromiumを使用")
    args = parser.parse_args()
    if not __debug__:
        parser.error("検証には最適化オプション -O を付けずに実行してください。")
    if not shutil.which("pdftotext"):
        parser.error("印刷の検査にはPopplerのpdftotextが必要です。")
    if not (ROOT / "dist/manabi-tools.html").is_file():
        parser.error("先に node scripts/build.js を実行してください。")
    with tempfile.TemporaryDirectory() as tmp, local_site() as url, sync_playwright() as p:
        with p.chromium.launch(executable_path=args.chromium, downloads_path=tmp) as browser:
            for file in ("index.html", "dist/manabi-tools.html"):
                exercise(browser, Path(tmp), url, file)


if __name__ == "__main__":
    main()
