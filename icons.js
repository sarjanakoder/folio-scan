const paths = {
  scan:'M9 3H4a1 1 0 0 0-1 1v5m12-6h5a1 1 0 0 1 1 1v5M3 15v5a1 1 0 0 0 1 1h5m6 0h5a1 1 0 0 0 1-1v-5M7 12h10',
  camera:'M8 6l1.5-2h5L16 6h4a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 4 6z M16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  crop:'M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14',
  enhance:'m4 19 10-10 2 2L6 21zM16 2v4m-2-2h4m1 10v4m-2-2h4M7 5v4M5 7h4',
  pages:'M8 3h9l3 3v12H8z M17 3v4h3M4 7v14h12',
  save:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  library:'M3 9h18v11H3zM4 6h16M6 3h12m-8 10h4',
  upload:'M12 16V3m-5 5 5-5 5 5M3 16v4h18v-4',
  plus:'M12 5v14M5 12h14', reset:'M4 9a8 8 0 1 1 0 6M4 3v6h6',
  switch:'M4 8h14l-3-3m5 11H6l3 3', flash:'m14 2-9 12h6l-1 8 9-13h-6z',
  sheet:'M5 2h9l5 5v15H5z M14 2v6h5M8 13h8m-8 4h6',
  shield:'M12 2 4 5v6c0 5 4 8 8 11 4-3 8-6 8-11V5z M8 12l3 3 5-6',
  check:'m4 12 5 5L20 6', image:'M3 4h18v16H3z M4 17l5-6 4 4 3-3 5 5 M14 8h.1',
  grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  share:'M12 15V2m-4 4 4-4 4 4M7 9H4v12h16V9h-3',
  grip:'M8 6h1m6 0h1m-8 6h1m6 0h1m-8 6h1m6 0h1',
  trash:'M4 6h16m-12 0V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  left:'m14 6-6 6 6 6',right:'m10 6 6 6-6 6', close:'m5 5 14 14m0-14L5 19'
};
export function icon(name) {
  return '<svg viewBox="0 0 24 24" class="icon" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + paths[name] + '"/></svg>';
}
