(function () {
  "use strict";

  window.manabi.timetable = function ({ plans }, { el, btn, save, csv }) {
    const section = el("section", "weekly-plan");
    const heading = el("h4", "", "週間時間割");
    const controls = el("div", "weekly-controls screen");
    const picker = el("select");
    picker.setAttribute("aria-label", "表示する時間割の順位");
    for (const [i, plan] of plans.entries()) {
      const option = el("option", "", plan.title);
      option.value = String(i);
      picker.append(option);
    }
    const download = btn("この時間割をCSV保存", "btn", () => {
      const index = picker.selectedIndex;
      save("timetable-" + (index + 1) + ".csv", csv(plans[index]), "text/csv;charset=utf-8");
    });
    controls.append(picker, download);

    const wrap = el("div", "table-scroll");
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", "週間時間割");
    function show() {
      const plan = plans[picker.selectedIndex];
      const grid = el("table");
      grid.setAttribute("aria-label", plan.title);
      const head = grid.createTHead().insertRow();
      for (const day of plan.headers) {
        const cell = el("th", "", day);
        cell.scope = "col";
        head.append(cell);
      }
      const body = grid.createTBody();
      for (const [period, ...days] of plan.rows) {
        const row = body.insertRow();
        const time = el("th", "", period);
        time.scope = "row";
        row.append(time);
        for (const lesson of days) row.insertCell().textContent = lesson;
      }
      heading.textContent = "週間時間割　" + plan.title;
      wrap.replaceChildren(grid);
    }
    picker.onchange = show;
    show();
    section.append(heading, controls, wrap);
    return section;
  };
})();
