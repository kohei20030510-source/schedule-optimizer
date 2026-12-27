(function () {
  "use strict";

  // Each entry is a stroke path on a 24 × 24 grid.
  const shapes = {
    meetings: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2 M8 3v4M16 3v4M3 10h18 M8 15l3 3 5-5",
    paper: "M4 3h11v6M4 3v18h14v-7 M8 8h3 M9 16l1-4 9-9 3 3-9 9zM17 5l3 3",
    analysis: "M3 3v18h18 M7 16v-5M12 16V9M17 16v-3 M5 8l6-4 6 5 4-4",
    attendance: "M9 4h6v4H9z M8 5H4v16h16V5h-4M8 14l3 3 5-6",
    "work-hours": "M8 9a3 3 0 1 0 0-6 3 3 0 1 0 0 6 M3 17q0-6 7-5 M22 15a6 6 0 1 1-12 0 6 6 0 1 1 12 0 M16 12v3l2 1",
    "makeup-slots": "M3 7h18l-4-4 M3 17h18 M7 21l-4-4 4-4",
    "score-distribution": "M2 20h20 M4 20v-6h4v6 M8 20V7h4v13 M12 20V4h4v16 M16 20v-9h4v9",
    "seat-planner": "M3 5h18 M3 10h4v3H3z M10 10h4v3h-4z M17 10h4v3h-4z M3 17h4v3H3z M10 17h4v3h-4z M17 17h4v3h-4z",
    "course-plan": "M3 4h18v16H3z M3 9h18 M9 9v11 M15 9v11 M3 15h12",
    "word-frequency": "M4 4v16 M8 6h12 M8 12h9 M8 18h5",
    "word-choice": "M3 5h7v5H3z M14 5h7v5h-7zM3 14h7v5H3zM14 17l3 2 4-6",
    "parallel-text": "M3 6h6 M3 12h6 M3 18h6 M15 6h6 M15 12h6 M15 18h6 M12 3v18",
    "exam-pacing": "M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M9 2h6 M12 2v4 M12 14l3-4 M18 8l2-2",
    "review-priority": "M4 6h10M4 12h8M4 18h6M18 20V5l-3 3M18 5l3 3",
    "question-picker": "M5 4h14v16H5zM9 9q2-4 5-1t-2 5M12 16h.1",
    integers: "M9 3L6 21 M18 3l-3 18 M4 9h17 M3 15h17",
    equations: "M4 8h16M4 16h16",
    exponents: "M4 11l9 9 M13 11l-9 9 M15 6q2-4 5-1t-5 6h6",
    vectors: "M3 21l17-17h-8 M20 4v8 M4 5v4 M16 20h4",
    counting: "M12 3v5M5 13V8h14v5M2 15h6v5H2zM16 15h6v5h-6z",
    complex: "M3 15h18M9 3v18 M9 15l8-9 M18 6a1 1 0 1 0-2 0 1 1 0 1 0 2 0",
    regression: "M3 3v18h18 M6 17L21 5 M7 11h.6 M12 16h.6 M19 10h.6 M12 6h.6",
    "unit-converter": "M3 5h12v5H3z M9 14h12v5H9z M6 5v2M10 5v2M13 14v2M17 14v2",
    rotation: "M4 12a8 8 0 1 0 3-6 M3 4v6h6 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    "break-even": "M3 3v18h18M3 21 20 4M3 11l17 4",
    gpa: "M4 6l8-3 8 3-8 4z M4 10v8l8 3 8-3v-8 M12 10v11",
    "required-score": "M21 12a9 9 0 1 1-9-9 M16 12a4 4 0 1 1-4-4 M12 12L21 3 M17 3v4h4",
    all: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    classroom: "M3 4h18v13H3z M12 17v4 M8 21h8 M6 11l3-3 4 4 5-5",
    study: "M12 6Q8 3 2 5v14q5-2 10 1 5-3 10-1V5q-6-2-10 1v14",
    math: "M18 4H6l7 8-7 8h12v-3M18 4v3",
    campus: "M1 9l11-5 11 5-11 5z M5 11v6q7 6 14 0v-6 M22 10v6",
    help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9c0-4 6-4 6 0 0 2-3 2-3 5M12 17h.01",
    bookmark: "M5 5q0-2 2-2h10q2 0 2 2v16l-7-4-7 4z",
    search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5",
    x: "M5 5l14 14M19 5 5 19",
    arrow: "M4 12h16M14 6l6 6-6 6",
    back: "M20 12H4M10 6l-6 6 6 6",
    shield: "M12 2q4 3 9 3-1 14-9 17Q4 19 3 5q5 0 9-3zM8 12l3 3 5-6",
    copy: "M8 8h13v13H8zM4 16H3V3h12v1",
    print: "M6 9V3h12v6 M6 17H2V9h20v8h-4M6 14h12v7H6z M18 11.5h.1",
    csv: "M12 3v12 M7 10l5 5 5-5 M4 15v6h16v-6",
    "meeting-planner": "M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3 M8 3v4M16 3v4M3 10h18 M8.5 15.5l2.5 2.4 5-5",
    "lesson-timetable": "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0 M12 6v6l4 2.5",
    "fee-comparison": "M5 3h14v18l-3-2-4 2-4-2-3 2z M9 7l3 4 3-4 M9 11h6 M9 14h6 M12 11v5",
    "lesson-report": "M3 5h18v14H3z M3 6l9 7 9-7",
    "question-analysis": "M3 3v18h18M8 16v-5 M13 16V5 M18 16V8",
    "shift-check": "M4 4h12v10H4z M9 10h11v10H9z M7 7h6",
    vocabulary: "M3 6h18v15H3z M6 3h12 M8 17l4-8 4 8M9 15h6",
    "reading-speed": "M12 6Q8 3 2 5v14q5-2 10 1 5-3 10-1V5q-6-2-10 1v14M5 9h3M5 13h3 M16 9h3M16 13h3",
    cloze: "M4 5h16M4 19h16M3 12h2M19 12h2M8 9h8v6H8z",
    unscramble: "M3 6h3c6 0 6 12 12 12h3l-3-3 M21 18l-3 3 M3 18h3q2 0 4-3 M14 9q2-3 4-3h3l-3-3 M21 6l-3 3",
    "exercise-plan": "M3 5l2 2 3-4 M3 12l2 2 3-4 M3 19l2 2 3-4 M12 6h9M12 13h9M12 20h9",
    "review-plan": "M3 4v6h6 M3 10a9 9 0 1 1 2 8 M12 7v5l4 2",
    probability: "M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3 M7.5 7.5h.7v.7h-.7zM16 7.5h.7v.7H16zM11.7 11.7h.6v.6h-.6zM7.5 16h.7v.7h-.7z M16 16h.7v.7H16z",
    sequences: "M2 20h20 M3 16h4v4H3z M10 11h4v9h-4z M17 5h4v15h-4z",
    quadratics: "M3 15h18M12 3v18 M4 5q8 27 16 0",
    trigonometry: "M3 20V4l18 16zM3 16h4v4M14 20q0-3 2-4",
    remainders: "M5 12H2m4-7h15v14H6z M10 12h7 M13.5 9h.1M13.5 15h.1",
    calculus: "M6 19q4 3 5-2l2-10q1-5 5-2 M7 12h10",
    scale: "M4 20V3l17 17z M8 16v-4l4 4z M4 7h2 M4 11h1",
    fit: "M3 4h18M3 8v9q0 3 3 3h2v-9M21 8v9q0 3-3 3h-2v-9M8 12h8M5 2V6M19 2V6",
    statistics: "M3 19h18 M4 16c5 0 4-12 8-12s3 12 8 12M12 16v-2 M12 10v-1",
    demand: "M3 3v18h18 M6 6l13 11 M6 18Q8 6 19 5",
    growth: "M3 18l6-7 4 3 8-9M14 5h7v7",
    report: "M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6M9 16h5",
  };

  function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", shapes[name]);
    svg.append(path);
    return svg;
  }

  window.manabi = { icon };
})();
