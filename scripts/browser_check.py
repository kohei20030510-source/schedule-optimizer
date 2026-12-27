"""全200本の動作例をChromiumで確認し、専用4本の保存データと印刷内容も検査する。"""

import argparse
import json
import os
import shutil
import subprocess
import tempfile
import threading
import wave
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

    expect(page.locator("#featured .card")).to_have_count(4)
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


def check_work_copy(page, tool_id):
    """表示上の結果と入力・進捗を、保存、編集、取消、復元の前後で照合する。"""
    def activate(selector):
        page.locator(selector).evaluate("button => button.click()")

    def read_backup():
        with page.expect_download() as item:
            activate("#save-work")
        return item.value.path().read_bytes()

    def result_text():
        return page.locator("#result").inner_text()

    page.locator("#work-name").fill("条件 A")
    if page.locator(".checklist input").count():
        activate(".checklist label:first-child input")
    if page.locator(".practice").count():
        activate(".practice > .work-actions > button:first-child")
        page.locator(".practice textarea").fill("途中式")
        page.get_by_role("button", name="答え合わせ", exact=True).click()
        page.get_by_role("button", name="要復習", exact=True).click()
        page.locator(".practice textarea").fill("下書き")
    activate("#pin")
    saved = read_backup()
    payload = json.loads(saved)
    assert "#" + payload["id"] == tool_id
    data = payload["data"]
    assert data["variants"] == [data["current"]]
    progress = data["current"]["progress"]
    if page.locator(".practice").count():
        assert progress["marks"][0]["response"] == "途中式"
        assert progress["responses"]["1"] == "下書き"
    if page.locator(".checklist input").count():
        assert progress["done"] == [0]
    text = result_text()
    activate("#reset")
    expect(page.locator("#actions")).to_be_hidden()
    activate("#undo")
    assert result_text() == text
    activate("#redo")
    expect(page.locator("#actions")).to_be_hidden()
    activate("#use-variant")
    assert result_text() == text
    activate("#clear-extra")
    activate("#run")
    expect(page.locator("#error")).to_be_hidden()
    activate("#compare-now")
    expect(page.locator("#changes")).not_to_be_empty()
    activate("#reset")
    with page.expect_file_chooser() as picker:
        activate("#load-work")
    picker.value.set_files({"name": "test.json", "mimeType": "application/json", "buffer": saved})
    expect(page.locator("#work-name")).to_have_value("条件 A")
    assert read_backup() == saved, tool_id
    assert result_text() == text, tool_id


def check_pro(page, folder):
    """新着30本の一覧と、5分野の専用画面を操作する。"""
    base = page.url.split("#")[0]

    def lab_button(name):
        return page.locator(".lab-view").get_by_role("button", name=name, exact=True)

    def download(name):
        with page.expect_download() as item:
            lab_button(name).click()
        return item.value.path().read_bytes()

    page.goto(base + "#pro")
    expect(page.locator(".card .new-tag")).to_have_count(30)
    all_links = set(page.locator(".card a").evaluate_all("links => links.map(a => a.hash)"))
    seen = set()
    for group, size in [("branch", 8), ("pedagogy", 4), ("computing", 4), ("inference", 7), ("dynamics", 7)]:
        tab = page.locator(f'#new-groups a[href="#pro-{group}"]')
        tab.click()
        expect(tab).to_have_attribute("aria-current", "true")
        expect(page.locator(".card")).to_have_count(size)
        seen.update(page.locator(".card a").evaluate_all("links => links.map(a => a.hash)"))
    assert len(seen) == 30 and seen == all_links

    page.goto(base + "#family-merge")
    target = page.get_by_label("送信先の画面で確認した宛先ID")
    target.fill("F02")
    lab_button("宛先を照合して表示").click()
    expect(page.locator(".branch-flag")).to_contain_text("一致しません")
    expect(page.locator(".branch-letter")).to_have_count(0)
    target.fill("F01")
    lab_button("宛先を照合して表示").click()
    expect(lab_button("本文をテキスト保存")).to_be_disabled()
    page.locator(".branch-agree input").check()
    letter = download("本文をテキスト保存").decode("utf-8-sig")
    assert "学習者A" in letter and "学習者B" not in letter
    page.get_by_label("文面を確認する生徒ID").select_option("1")
    expect(target).to_have_value("")
    expect(page.locator(".branch-letter")).to_have_count(0)

    page.goto(base + "#meta-forest")
    initial = download("図をSVG保存")
    lab_button("1件ずつ除外").click()
    assert download("図をSVG保存") != initial

    page.goto(base + "#robot-arm")
    lab_button("再生").click()
    lab_button("停止").click()
    page.locator(".lab-view input[type=range]").first.fill("0")
    assert "関節".encode() in download("図をSVG保存")

    page.goto(base + "#exam-forms")
    expect(lab_button("全版を配布用に印刷")).to_be_visible()
    page.evaluate("window.originalPrint = window.print; window.print = () => {}")
    page.emulate_media(media="print")
    page.locator(".edu-panel button").nth(1).evaluate("b => b.click()")
    expect(page.locator(".edu-print .edu-paper")).to_have_count(3)
    path = folder / "forms.pdf"
    page.pdf(path=str(path), prefer_css_page_size=True)
    text = subprocess.check_output(["pdftotext", str(path), "-"], text=True)
    assert text.count("解答用問題冊子") == text.count("\f") == 3 and "正解" not in text and "S01" not in text
    page.evaluate("window.print = window.originalPrint; window.dispatchEvent(new Event('afterprint'))")
    page.emulate_media(media="null")
    expect(page.locator(".edu-print")).to_have_count(0)

    page.goto(base + "#score-link")
    page.locator(".edu-panel input[type=range]").fill("80")
    expect(page.locator(".edu-reading")).to_contain_text("80点")
    assert b"<svg" in download("図をSVG保存")
    page.goto(base + "#error-rules")
    group = download("抽出名簿をCSV保存").decode("utf-8-sig")
    assert "受験ID" in group and "S0" in group

    page.goto(base + "#compass-board")
    lab_button("前の手順").click()
    expect(page.get_by_label("表示する作図手順")).to_have_value("6")
    lab_button("次の手順").click()
    initial = page.locator("#field-steps").input_value()
    page.get_by_label("追加する命令").select_option(label="中点")
    page.get_by_placeholder("新しい名前").fill("K")
    lab_button("手順を追加").click()
    expect(page.locator("#field-steps")).to_have_value(initial + "\n中点 K A B")
    page.locator("#undo").click()
    expect(page.locator("#field-steps")).to_have_value(initial)

    page.goto(base + "#chip-step")
    lab_button("条件まで進む").click()
    expect(page.locator(".edu-reading")).to_contain_text("[8] ← 33")
    page.goto(base + "#os-dispatch")
    page.get_by_label("スケジューリング方式").select_option("2")
    lab_button("次の区間").click()
    expect(page.get_by_label("実行区間", exact=True)).to_have_value("1")
    page.goto(base + "#parse-forest")
    lab_button("次の木").click()
    expect(page.get_by_label("木の番号")).to_have_value("2")

    page.goto(base + "#pixel-palette")
    data = download("処理後をPNG保存")
    assert data.startswith(b"\x89PNG")
    page.locator(".cs-upload input[type=file]").set_input_files(
        {"name": "study.png", "mimeType": "image/png", "buffer": data}
    )
    picture = page.locator("#field-picture")
    expect(picture).not_to_have_value("")
    with page.expect_download() as item:
        page.locator("#save-work").click()
    saved = item.value.path().read_text(encoding="utf-8-sig")
    assert picture.input_value() in saved and "study.png" not in saved
    page.get_by_role("button", name="見本に戻す").click()
    expect(picture).to_have_value("")


def check_advanced(page, folder):
    """応用20本の絞り込み・専用操作と、配布した用紙から採点表までの流れを確認する。"""
    base = page.url.split("#")[0]

    def lab_button(name):
        return page.locator(".lab-view").get_by_role("button", name=name, exact=True)

    page.goto(base + "#advanced")
    expect(page.locator(".card")).to_have_count(20)
    expect(page.locator(".card .new-tag")).to_have_count(20)
    all_links = set(page.locator(".card a").evaluate_all("links => links.map(a => a.hash)"))
    seen = set()
    for group, size in [("academy", 6), ("physics", 6), ("models", 5), ("logic", 3)]:
        # 塾・演習と工学実験は共に6本。件数だけでは切替前の一覧も一致する。
        tab = page.locator(f'#new-groups a[href="#advanced-{group}"]')
        tab.click()
        expect(tab).to_have_attribute("aria-current", "true")
        expect(page.locator(".card")).to_have_count(size)
        seen.update(page.locator(".card a").evaluate_all("links => links.map(a => a.hash)"))
    assert len(seen) == 20 and seen == all_links

    page.locator('#cards a[href="#equation-audit"]').click()
    expect(page.locator(".proof-inspect")).to_contain_text("失った解　0")
    page.locator(".proof-steps button").first.click()
    expect(page.locator(".proof-inspect h4")).to_have_text("1行目の検算")
    page.goto(base + "#symbolic-slope")
    page.locator(".math-controls [type=checkbox]").check()
    page.locator(".math-controls [type=range]").fill("200")
    expect(page.locator(".math-plot output")).to_contain_text("傾き 2")
    expect(page.locator(".math-plot line")).to_have_count(1)

    page.goto(base + "#adaptive-quiz")
    previous = page.locator("#field-responses").input_value()
    page.get_by_placeholder("解答を入力", exact=True).fill("0")
    lab_button("解答して次へ").click()
    expect(page.locator("#field-responses")).not_to_have_value(previous)
    lab_button("最後の解答を取り消す").click()
    expect(page.locator("#field-responses")).to_have_value(previous)

    page.goto(base + "#slider-crank")
    readings = page.locator(".crank-readout strong")
    lab_button("再生").click()
    expect(readings.first).not_to_have_text("55")
    lab_button("一時停止").click()
    lab_button("内側死点").click()
    expect(readings.nth(2)).to_have_text("0")
    inner = float(readings.nth(1).inner_text())
    lab_button("外側死点").click()
    expect(readings.nth(2)).to_have_text("0")
    assert float(readings.nth(1).inner_text()) > inner
    with page.expect_download() as item:
        lab_button("図をPNG保存").click()
    assert item.value.path().read_bytes().startswith(b"\x89PNG")

    page.goto(base + "#sheet-scan")
    with page.expect_download() as item:
        lab_button("用紙をSVG保存").click()
    blank = item.value.path().read_text(encoding="utf-8-sig")
    assert blank.count("<circle") == 48 and "S01" not in blank and "ABDCACDBADCB" not in blank
    # 通常の印刷ダイアログを止めて配布用紙だけをPDFに出し、ページ数と内容を確認。
    page.emulate_media(media="print")
    page.evaluate("window.originalPrint = window.print; window.print = () => {}")
    page.locator(".scan-view button").first.evaluate("e => e.click()")
    expect(page.locator(".scan-print")).to_be_visible()
    path = folder / "blank.pdf"
    page.pdf(path=str(path), prefer_css_page_size=True)
    page.evaluate("window.print = window.originalPrint; window.dispatchEvent(new Event('afterprint'))")
    page.emulate_media(media="null")
    text = subprocess.check_output(["pdftotext", str(path), "-"]).decode()
    assert text.count("\f") == 1 and "受験ID" in text.replace(" ", "") and "S01" not in text, text[:200]

    # 保存した白紙をブラウザ内でラスタライズし、先頭だけ二重マークの模擬答案を作る。
    png = page.evaluate("""async svg => {
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 1000;
        canvas.height = 1414;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0, 1000, 1414);
        function mark(q, k) {
            ctx.beginPath();
            ctx.arc(187 + 62 * k, 269 + q * 52, 13, 0, 2 * Math.PI);
            ctx.fill();
        }
        mark(0, 1);
        [...'ABDCACDBADCB'].forEach((c, q) => mark(q, 'ABCD'.indexOf(c)));
        return Array.from(new Uint8Array(await (await new Promise(r => canvas.toBlob(r))).arrayBuffer()));
    }""", blank)
    page.locator(".scan-view input[type=file]").set_input_files(
        {"name": "marks.png", "mimeType": "image/png", "buffer": bytes(png)})
    answers = page.locator(".scan-correction input")
    expect(answers.first).to_have_value("?BDCACDBADCB")
    lab_button("A").click()
    expect(answers.first).to_have_value("ABDCACDBADCB")
    answers.last.fill("S03")
    lab_button("この答案を採点表に追加").click()
    expect(page.locator("#result")).to_contain_text("S03")
    with page.expect_download() as item:
        page.locator("#save-work").click()
    saved = item.value.path().read_bytes()
    assert b"S03,ABDCACDBADCB" in saved and b"marks.png" not in saved and len(saved) < 5000
    page.locator("#undo").click()
    expect(page.locator("#result")).not_to_contain_text("S03")



def check_fifty(page, folder):
    """5分野の絞り込み、音声の区間指定、ノートと録音の分離を確認する。"""
    page.goto(page.url.split("#")[0] + "#plus")
    expect(page.locator(".card")).to_have_count(50)
    seen = set()
    for group, size in [("school", 13), ("lessons", 12), ("research", 6), ("design", 12), ("undergrad", 7)]:
        page.locator(f'#new-groups a[href="#plus-{group}"]').click()
        expect(page.locator(".card")).to_have_count(size)
        seen.update(page.locator(".card a").evaluate_all("links => links.map(a => a.hash)"))
    assert len(seen) == 50
    page.locator('#cards a[href="#audio-notes"]').click()
    # 無音のテスト信号だけを端末内で用意する。
    path = folder / "silence.wav"
    with wave.open(str(path), "wb") as sample:
        sample.setframerate(8000)
        sample.setsampwidth(1)
        sample.setnchannels(1)
        sample.writeframes(b"\x80" * 80000)
    page.locator(".recorder input").set_input_files(path)
    expect(page.locator(".recorder p")).to_contain_text("00:10")
    page.locator("#reset").click()
    page.locator("#field-chapters").fill("00:01 目的\n00:04 方法")
    page.get_by_text("長さを反映", exact=True).click()
    expect(page.locator("#field-duration")).to_have_value("00:10")
    page.locator("#run").click()
    page.locator(".recorder select").select_option("2")
    page.get_by_role("button", name="00:01から反復").click()
    audio = page.locator("audio")
    expect(audio).to_have_js_property("paused", False)
    expect(audio).to_have_js_property("playbackRate", 2)
    page.get_by_text("区間解除・停止", exact=True).click()
    expect(audio).to_have_js_property("paused", True)
    audio.evaluate("e => e.currentTime = 6")
    page.get_by_text("時刻をメモに追加", exact=True).click()
    page.keyboard.type("memo")
    page.locator("#run").click()
    expect(page.locator(".cue-row")).to_have_count(3)
    with page.expect_download() as backup:
        page.locator("#save-work").click()
    contents = backup.value.path().read_bytes()
    assert len(contents) < 1500 and b"silence.wav" not in contents and b"00:06 memo" in contents
    page.get_by_text("音声を外す", exact=True).click()
    expect(page.locator(".cue-row button").first).to_be_disabled()
    page.locator("#sample").click()
    page.locator("#back").click()
    expect(page.locator(".card")).to_have_count(7)
    page.locator('[data-group="all"]').click()
    expect(page.locator(".card")).to_have_count(200)



def check_new_tools(page, folder):
    """追加分の直リンク・絞り込み、図の保存、原稿の改ページを実際の画面で確かめる。"""
    page.goto(page.url.split("#")[0] + "#new")
    expect(page.locator(".card")).to_have_count(32)
    expect(page.locator("#archive-info")).to_be_visible()
    page.locator("#query").fill("放物線")
    expect(page.locator(".card")).to_have_count(1)
    page.locator('#cards a[href="#function-plot"]').click()
    expect(page.locator(".line-figure polyline")).to_have_count(2)
    with page.expect_download() as item:
        page.locator(".line-figure button").click()
    svg = item.value.path().read_text()
    assert svg.startswith('<svg xmlns="http://www.w3.org/2000/svg"') and svg.count("<polyline") == 2
    assert "NaN" not in svg and "Infinity" not in svg
    page.locator("#back").click()
    expect(page.locator("#archive-info")).to_be_visible()
    page.locator("#clear-search").click()
    for group, count in [("office", 34), ("college", 38), ("engineering", 39), ("teaching", 26)]:
        page.locator(f'[data-group="{group}"]').click()
        expect(page.locator(".card")).to_have_count(count)
    page.locator('#cards a[href="#writing-grid"]').click()
    page.locator("#field-body").fill("あ\n" * 20)
    page.locator("#run").click()
    expect(page.locator(".manuscript svg")).to_have_count(1)
    page.locator("#field-body").fill("あ\n" * 21)
    page.locator("#run").click()
    expect(page.locator(".manuscript svg")).to_have_count(2)
    path = folder / "manuscript.pdf"
    page.pdf(path=path, prefer_css_page_size=True)
    text = subprocess.check_output(["pdftotext", str(path), "-"]).decode()
    assert text.count("\f") == 2 and "コメント" in text and "使用マス" not in text
    page.locator("#sample").click()
    page.locator("#back").click()
    page.locator('[data-group="all"]').click()
    expect(page.locator(".card")).to_have_count(200)


def check_note_pdf(page, folder):
    """公開版と同じオフライン条件で、画像読込、並べ替え、復元とPDF出力を確認する。"""
    page.goto(page.url.split("#")[0] + "#latest")
    expect(page.locator(".card")).to_have_count(17)
    expect(page.locator(".new-tag")).to_have_count(0)
    page.locator('a[href="#course-combinations"]').click()
    weekly = page.locator(".weekly-plan")
    weekly.locator("select").select_option("1")
    expect(weekly.locator("h4")).to_contain_text("2位")
    with page.expect_download() as sheet:
        weekly.locator("button").click()
    second = sheet.value.path().read_text(encoding="utf-8-sig")
    assert "文章表現" in second and "材料実験" not in second
    weekly.locator("select").select_option("0")
    page.locator("#back").click()
    page.locator('a[href="#plane-truss"]').click()
    expect(page.locator(".line-figure circle")).to_have_count(6)
    with page.expect_download() as diagram:
        page.locator(".line-figure button").click()
    drawing = diagram.value.path().read_text()
    assert "変形後" in drawing and "NaN" not in drawing and "-10 kN" in drawing
    page.locator("#back").click()
    page.locator('a[href="#note-pdf"]').click()
    studio = page.locator("#studio.note-pdf")
    expect(studio.locator(".note-sheet canvas")).to_be_visible()

    def click(label):
        studio.get_by_role("button", name=label, exact=True).click()

    def download(label):
        with page.expect_download(timeout=30000) as item:
            click(label)
        return item.value.path().read_bytes()

    def check_pdf(count):
        expect(studio.locator(".note-viewer")).to_have_attribute("aria-busy", "false")
        data = download("PDFを作成")
        assert data.startswith(b"%PDF-1.4") and data.count(b"/Type /Page ") == count
        path = folder / "notes.pdf"
        path.write_bytes(data)
        assert subprocess.check_output(["pdftotext", str(path), "-"]).count(b"\f") == count
        assert b"test-input" not in data and b"Exif\x00\x00" not in data
        return data

    check_pdf(1)
    click("1枚目を編集")
    click("右回転")
    click("後へ移動")
    studio.locator(".note-options select").nth(1).select_option("1")
    studio.locator(".note-edit input[type=checkbox]").check()
    studio.locator(".note-crop input").first.press("ArrowRight")
    saved = download("作業を保存")
    photo = json.loads(saved)["data"]["photos"][1]
    assert photo["angle"] == 90 and photo["mono"] and photo["crop"] == [1, 0, 0, 0]
    pdf = check_pdf(2)
    click("新規")
    expect(studio.locator(".note-action")).to_be_disabled()
    with page.expect_file_chooser() as picker:
        click("作業を読込")
    picker.value.set_files({"name": "notes.json", "mimeType": "application/json", "buffer": saved})
    expect(studio.locator(".note-action")).to_be_enabled()
    assert download("作業を保存") == saved
    assert check_pdf(2) == pdf

    click("新規")
    raw = studio.locator(".note-drop").screenshot()
    picker = studio.locator("input[type=file]")
    good = {"name": "test-input.png", "mimeType": "image/png", "buffer": raw}
    bad = {"name": "bad.jpg", "mimeType": "image/jpeg", "buffer": b"not a photo"}
    picker.set_input_files([good, bad])
    expect(studio.locator(".warning")).to_be_visible()
    expect(studio.locator(".note-thumb")).to_have_count(0)
    picker.set_input_files([good, good])
    expect(studio.locator(".note-thumb")).to_have_count(2)
    studio.locator(".note-options select").first.select_option("landscape")
    click("この写真を削除")
    expect(studio.locator(".note-thumb")).to_have_count(1)
    assert b"/MediaBox [0 0 841.89 595.28]" in check_pdf(1)
    page.locator("#back").click()
    expect(page.locator(".card")).to_have_count(17)
    page.locator('[data-group="all"]').click()
    expect(page.locator(".card")).to_have_count(200)


def check_examples(page):
    links = page.locator("#cards .card a")
    expect(links).to_have_count(196)
    for tool_id in links.evaluate_all("links => links.map(link => link.hash)"):
        page.locator(f'#cards a[href="{tool_id}"]').click()
        expect(page.locator("#result")).to_be_visible()
        expect(page.locator("#error")).to_be_hidden()
        page.locator("#run").click()
        expect(page.locator("#copy")).to_be_visible()
        assert page.locator("#result").inner_text().strip(), tool_id
        check_work_copy(page, tool_id)
        page.locator("#back").click()
        expect(page.locator("#catalog")).to_be_visible()


def check_import_and_review(page):
    def upload(data):
        with page.expect_file_chooser() as choose:
            page.locator("#fields .input-title button").first.click()
        choose.value.set_files({"name": "data.csv", "mimeType": "text/csv", "buffer": data})

    page.locator('#cards a[href="#regression"]').click()
    page.locator("#new-work").click()
    expect(page.locator("#undo")).to_be_disabled()
    expect(page.locator("#variants")).to_be_disabled()
    samples = "1,3\n2,5\n3,7\n4,9\n5,11\n6,13\n7,15\n8,17"
    upload(samples.replace("\n", "\r\n").encode("utf-8-sig"))
    expect(page.locator("#field-data")).to_have_value(samples)
    page.locator("#run").click()
    expect(page.locator("#error")).to_be_hidden()
    upload(b"\x80\x81")
    expect(page.locator("#notice")).to_contain_text("UTF-8")
    expect(page.locator("#field-data")).to_have_value(samples)
    table = page.locator("#result .sheet").first
    table.locator("input").fill("17")
    expect(table.locator("tbody tr:visible")).to_have_count(1)
    with page.expect_download() as item:
        table.locator("button").click()
    assert len(item.value.path().read_text(encoding="utf-8-sig").splitlines()) == 2
    page.locator("#back").click()

    page.locator('#cards a[href="#equations"]').click()
    page.locator(".practice button").first.click()
    page.get_by_role("button", name="要復習を解き直す", exact=False).click()
    page.locator(".practice textarea").fill("検算済み")
    page.get_by_role("button", name="答え合わせ", exact=True).click()
    page.get_by_role("spinbutton", name="部分点").fill("3")
    page.get_by_role("button", name="点で記録", exact=True).click()
    expect(page.locator(".practice > .work-actions strong")).to_contain_text("3/30点")
    page.locator("#back").click()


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
        check_pro(page, folder)
        check_advanced(page, folder)
        check_fifty(page, folder)
        check_new_tools(page, folder)
        check_note_pdf(page, folder)
        check_examples(page)
        check_import_and_review(page)
        check(page, folder)
        assert not errors, errors
        print(f"{file} の全200本を確認しました。")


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
