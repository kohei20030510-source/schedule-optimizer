(function () {
  "use strict";

  // 録音はブラウザ内の一時URLだけで扱い、保存・コピーするノートとは切り離す。
  window.manabi.recording = function recording({ el, btn, announce }) {
    const player = el("audio");
    player.controls = true;
    player.preload = "metadata";
    player.setAttribute("aria-label", "講義録音");
    const container = el("section", "recorder screen");
    const file = el("input");
    file.type = "file";
    file.accept = "audio/*";
    file.hidden = true;
    const status = el("p", "hint");
    status.setAttribute("role", "status");
    const speed = el("select");
    speed.setAttribute("aria-label", "再生速度");
    for (const factor of [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) speed.add(new Option(factor + "倍", factor));
    speed.value = "1";
    speed.onchange = () => { player.playbackRate = Number(speed.value); };
    const label = el("span", "hint");
    const tools = el("div", "work-actions");
    const timestamp = seconds => [Math.floor(seconds / 60), Math.floor(seconds % 60)].map(n => String(n).padStart(2, "0")).join(":");
    const ready = () => Number.isFinite(player.duration) && player.duration > 0 && player.readyState >= 1;
    let url;
    let playback;
    let frame;
    let controls;
    function pause() {
      playback = null;
      cancelAnimationFrame(frame);
      player.pause();
      label.textContent = "";
    }
    function update() {
      for (const control of container.querySelectorAll(".needs-audio")) control.disabled = !ready();
      if (!controls) return;
      for (const button of controls.querySelectorAll("button")) {
        button.disabled = !ready() || +button.dataset.start >= player.duration;
      }
    }
    function discard() {
      controls = null;
      reset();
    }
    function reset() {
      pause();
      if (url) URL.revokeObjectURL(url);
      url = null;
      player.removeAttribute("src");
      player.load();
      speed.value = "1";
      file.value = "";
      status.textContent = "録音の利用許可を確認し、端末にある音声を選んでください。音声は保存・送信されません。";
      update();
    }
    const onError = () => {
      if (!url) return;
      reset();
      status.textContent = "この音声を再生できません。ブラウザが対応しているMP3やWAVなどをお試しください。";
    };
    player.onerror = onError;
    file.onchange = () => {
      const next = file.files[0];
      if (!next) return;
      reset();
      url = URL.createObjectURL(next);
      player.onloadedmetadata = () => {
        if (!Number.isFinite(player.duration) || player.duration >= 360000 || !player.duration) return onError();
        player.playbackRate = Number(speed.value);
        status.textContent = next.name + "（" + timestamp(player.duration) + "）　録音とメモの時刻が合うか確認してください。";
        update();
      };
      status.textContent = "音声を読み込んでいます。";
      player.src = url;
    };
    function write(target, value) {
      target.value = value;
      target.dispatchEvent(new Event("input", { bubbles: true }));
      target.focus();
    }
    function append() {
      const text = document.getElementById("field-chapters");
      const prefix = text.value.trimEnd();
      const time = timestamp(player.currentTime);
      write(text, (prefix ? prefix + "\n" : "") + time + " ");
      text.setSelectionRange(text.value.length, text.value.length);
      text.scrollTop = text.scrollHeight;
    }
    function insertDuration() {
      write(document.getElementById("field-duration"), timestamp(Math.ceil(player.duration)));
    }
    function check() {
      if (!playback || player.paused) return;
      const { end, seek, loop } = playback;
      if (player.currentTime >= end) {
        if (!loop) return pause();
        player.currentTime = seek;
      }
      frame = requestAnimationFrame(check);
    }
    player.onplay = () => {
      cancelAnimationFrame(frame);
      check();
    };
    function play() {
      player.play().catch(err => {
        if (err.name !== "AbortError") announce("音声ファイルと再生許可を確認してください。");
      });
    }
    player.onended = () => {
      if (playback?.loop) {
        player.currentTime = playback.seek;
        play();
      } else pause();
    };
    function start(cue, loop) {
      if (!ready()) return;
      pause();
      const end = Math.min(cue.end ?? player.duration, player.duration);
      playback = { end, seek: cue.seek, loop };
      player.currentTime = cue.seek;
      label.textContent = (loop ? "リピート　" : "区間指定　") + timestamp(cue.seek) + "〜" + timestamp(end);
      play();
    }
    function chapters(cues) {
      controls = el("section", "cue-list screen");
      controls.append(el("p", "hint", "音声を選ぶと、録音内の区間を再生できます。末尾を超える区間は録音の終わりまでです。"));
      for (const cue of cues) {
        const row = el("div", "cue-row");
        row.append(el("span", "", timestamp(cue.start)), el("span", "", cue.title));
        for (const loop of [false, true]) {
          const button = btn(loop ? "反復" : "再生", "btn", () => start(cue, loop));
          button.setAttribute("aria-label", timestamp(cue.start) + "から" + button.textContent);
          button.dataset.start = cue.start;
          row.append(button);
        }
        controls.append(row);
      }
      update();
      return controls;
    }
    tools.append(btn("音声を選ぶ", "btn", () => file.click()), speed, btn("音声を外す", "bare", reset));
    const markers = el("div", "work-actions");
    markers.append(btn("時刻をメモに追加", "btn needs-audio", append),
      btn("長さを反映", "bare needs-audio", insertDuration), btn("区間解除・停止", "bare needs-audio", pause));
    container.append(file, tools, status, player, label, markers);
    container.oninput = event => event.stopPropagation();
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && playback) player.pause();
    });
    reset();
    return {
      mount(fields) { fields.prepend(container); },
      pause, discard, chapters,
    };
  };
})();
