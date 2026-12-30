// The printer's characters beyond plain typing, and how text becomes bytes.
// Set 1 = upper case/graphics (code 145), set 2 = upper/lower case (code 17).
// Codes are from a chart printed on the real printer; dot shapes are approximate.
ImpactPrinter.charset = (() => {
  const { CUSTOM_MARK } = ImpactPrinter;
  const W = 6;
  const H = 8;
  const SET_CODE = { 1: 0x91, 2: 0x11 };

  // One byte per column, bit 0 = top row.
  const draw = test => Array.from({ length: W }, (_, x) =>
    Array.from({ length: H }, (_, y) => (test(x, y) ? 1 << y : 0)).reduce((a, b) => a | b, 0));
  const rows = (...lines) => draw((x, y) => lines[y]?.[x] === '#');

  const CX = 3;
  const CY = 3;
  const line = (left, right, up, down) => draw((x, y) =>
    (y === CY && ((left && x <= CX) || (right && x >= CX))) ||
    (x === CX && ((up && y <= CY) || (down && y >= CY))));
  const arc = (dx, dy) => draw((x, y) =>
    (y === CY && (x - CX) * dx > 0) || (x === CX && (y - CY) * dy > 0));
  const slope = y => Math.floor(y * W / H);

  const BOTH = code => ({ 1: code, 2: code });
  const ONE = code => ({ 1: code });
  // Not in the printer's set: sent as another character in reverse field.
  const REV = code => ({ rev: code });
  const EXTRA = true;

  // [character, name, codes by set, dots, extra]. Extras are offset variants
  // of other entries; variants that look identical at 6 x 8 are left out.
  const TABLE = [
    ['\u00a3', 'Pound', BOTH(0x5c), rows('.##...', '#..#..', '#.....', '###...', '#.....', '#.....', '#####.')],
    ['\u2191', 'Up arrow', BOTH(0x5e), rows('..#...', '.###..', '#.#.#.', '..#...', '..#...', '..#...', '..#...')],
    ['\u2190', 'Left arrow', BOTH(0x5f), rows('', '..#...', '.#....', '#####.', '.#....', '..#...')],
    ['\u03c0', 'Pi', ONE(0xde), rows('', '', '#####.', '.#.#..', '.#.#..', '.#.#..', '.#.#..')],
    ['\u2713', 'Tick', { 2: 0xba }, rows('', '', '....#.', '....#.', '...#..', '#..#..', '.##...')],

    ['\u25cf', 'Ball', ONE(0xd1), rows('', '..##..', '.####.', '######', '######', '.####.', '..##..')],
    ['\u25cb', 'Circle', ONE(0xd7), rows('', '..##..', '.#..#.', '#....#', '#....#', '.#..#.', '..##..')],
    ['\u2665', 'Heart', ONE(0xd3), rows('', '.#.#..', '#####.', '#####.', '.###..', '..#...')],
    ['\u2666', 'Diamond', ONE(0xda), rows('', '..#...', '.###..', '#####.', '.###..', '..#...')],
    ['\u2660', 'Spade', ONE(0xc1), rows('', '..#...', '.###..', '#####.', '#####.', '..#...', '.###..')],
    ['\u2663', 'Club', ONE(0xd8), rows('', '.###..', '.###..', '#####.', '#####.', '..#...', '.###..')],
    ['\u25e4', 'Triangle, top left', ONE(0xa9), draw((x, y) => x <= W - 1 - slope(y))],
    ['\u25e5', 'Triangle, top right', ONE(0xdf), draw((x, y) => x >= slope(y))],
    ['\u2573', 'Cross', ONE(0xd6), draw((x, y) => x === slope(y) || x === W - 1 - slope(y))],
    ['\u2572', 'Diagonal down', ONE(0xcd), draw((x, y) => x === slope(y))],
    ['\u2571', 'Diagonal up', ONE(0xce), draw((x, y) => x === W - 1 - slope(y))],

    ['\u2500', 'Line across', BOTH(0xc0), line(1, 1, 0, 0)],
    ['\u2502', 'Line down', BOTH(0xdd), line(0, 0, 1, 1)],
    ['\u253c', 'Crossing', BOTH(0xdb), line(1, 1, 1, 1)],
    ['\u250c', 'Corner, top left', BOTH(0xb0), line(0, 1, 0, 1)],
    ['\u2510', 'Corner, top right', BOTH(0xae), line(1, 0, 0, 1)],
    ['\u2514', 'Corner, bottom left', BOTH(0xad), line(0, 1, 1, 0)],
    ['\u2518', 'Corner, bottom right', BOTH(0xbd), line(1, 0, 1, 0)],
    ['\u251c', 'Tee, right', BOTH(0xab), line(0, 1, 1, 1)],
    ['\u2524', 'Tee, left', BOTH(0xb3), line(1, 0, 1, 1)],
    ['\u252c', 'Tee, down', BOTH(0xb2), line(1, 1, 0, 1)],
    ['\u2534', 'Tee, up', BOTH(0xb1), line(1, 1, 1, 0)],
    ['\u256d', 'Round corner, top left', ONE(0xd5), arc(1, 1)],
    ['\u256e', 'Round corner, top right', ONE(0xc9), arc(-1, 1)],
    ['\u2570', 'Round corner, bottom left', ONE(0xca), arc(1, -1)],
    ['\u256f', 'Round corner, bottom right', ONE(0xcb), arc(-1, -1)],
    ['\u231c', 'Frame corner, top left', ONE(0xcf), draw((x, y) => x === 0 || y === 0)],
    ['\u231d', 'Frame corner, top right', ONE(0xd0), draw((x, y) => x === W - 1 || y === 0)],
    ['\u231e', 'Frame corner, bottom left', ONE(0xcc), draw((x, y) => x === 0 || y === H - 1)],
    ['\u231f', 'Frame corner, bottom right', ONE(0xba), draw((x, y) => x === W - 1 || y === H - 1)],

    ['\u2588', 'Solid block', REV(0x20), draw(() => true)],
    ['\u2592', 'Checker', BOTH(0xa6), draw((x, y) => (x + y) % 2 === 0)],
    ['\u25a8', 'Hatch, rising', { 2: 0xa9 }, draw((x, y) => (x + y) % 3 === 0)],
    ['\u25a7', 'Hatch, falling', { 2: 0xdf }, draw((x, y) => (x - y + 9) % 3 === 0)],
    ['\u258c', 'Left half', BOTH(0xa1), draw(x => x < 3)],
    ['\u2590', 'Right half', REV(0xa1), draw(x => x >= 3)],
    ['\u2584', 'Bottom half', BOTH(0xa2), draw((x, y) => y >= 4)],
    ['\u2580', 'Top half', REV(0xa2), draw((x, y) => y < 4)],
    ['\u258e', 'Left quarter', BOTH(0xb4), draw(x => x < 2)],
    ['\u258f', 'Left edge', BOTH(0xa5), draw(x => x === 0)],
    ['\u2595', 'Right edge', BOTH(0xa7), draw(x => x === W - 1)],
    ['\u2594', 'Top edge', BOTH(0xa3), draw((x, y) => y === 0)],
    ['\u2581', 'Bottom edge', BOTH(0xa4), draw((x, y) => y === H - 1)],
    ['\u2582', 'Bottom quarter', BOTH(0xaf), draw((x, y) => y >= 6)],
    ['\u2583', 'Bottom three eighths', BOTH(0xb9), draw((x, y) => y >= 5)],
    ['\u2598', 'Quarter, top left', BOTH(0xbe), draw((x, y) => x < 3 && y < 4)],
    ['\u259d', 'Quarter, top right', BOTH(0xbc), draw((x, y) => x >= 3 && y < 4)],
    ['\u2596', 'Quarter, bottom left', BOTH(0xbb), draw((x, y) => x < 3 && y >= 4)],
    ['\u2597', 'Quarter, bottom right', BOTH(0xac), draw((x, y) => x >= 3 && y >= 4)],
    ['\u259a', 'Quarters, diagonal', BOTH(0xbf), draw((x, y) => (x < 3) === (y < 4))],

    ['\u23ba', 'Line across, row 2', ONE(0xc5), draw((x, y) => y === 1), EXTRA],
    ['\u23bb', 'Line across, row 3', ONE(0xc4), draw((x, y) => y === 2), EXTRA],
    ['\u23bc', 'Line across, row 6', ONE(0xc6), draw((x, y) => y === 5), EXTRA],
    ['\u23bd', 'Line across, row 7', ONE(0xd2), draw((x, y) => y === 6), EXTRA],
    ['\u23b8', 'Line down, column 2', ONE(0xd4), draw(x => x === 1), EXTRA],
    ['\u254e', 'Line down, column 3', ONE(0xc2), draw(x => x === 2), EXTRA],
    ['\u23b9', 'Line down, column 5', ONE(0xc8), draw(x => x === 4), EXTRA],
    ['\u{1fb87}', 'Right quarter', BOTH(0xaa), draw(x => x >= 4), EXTRA],
    ['\u{1fb82}', 'Top quarter', BOTH(0xb7), draw((x, y) => y < 2), EXTRA],
    ['\u{1fb83}', 'Top three eighths', BOTH(0xb8), draw((x, y) => y < 3), EXTRA],
    ['\u{1fb8c}', 'Checker, left half', ONE(0xdc), draw((x, y) => x < 3 && (x + y) % 2 === 0), EXTRA],
    ['\u{1fb8f}', 'Checker, bottom half', BOTH(0xa8), draw((x, y) => y >= 4 && (x + y) % 2 === 0), EXTRA],
  ];

  const specials = new Map(TABLE.map(([ch, name, codes, cols]) => [ch, { ch, name, codes, cols }]));

  function codesFor(ch) {
    if (ch === CUSTOM_MARK) return BOTH(0x96);
    const special = specials.get(ch);
    if (special) return special.codes;
    const c = ch.charCodeAt(0);
    if (c >= 0x61 && c <= 0x7a) return { 2: c - 0x20 };
    if (c >= 0x41 && c <= 0x5a) return { 1: c, 2: c + 0x80 };
    if (c >= 0x20 && c <= 0x5f && c !== 0x5c && c !== 0x5e && c !== 0x5f) return BOTH(c);
    return BOTH(0x3f);
  }

  /**
   * Bytes for one line of text, without the carriage return.
   * baseSet is the set to start in when the text itself has no preference.
   * Returns { bytes, set } where set is the one left active.
   */
  function encodeLine(text, baseSet, reversed = false) {
    const chars = [...text];
    const need = chars.map(codesFor);
    const first = need.find(codes => codes.rev === undefined && (codes[1] === undefined) !== (codes[2] === undefined));
    let set = first ? (first[1] !== undefined ? 1 : 2) : baseSet;
    // Always stated: whether the set survives a carriage return is untested.
    const bytes = [SET_CODE[set]];
    need.forEach(codes => {
      if (codes.rev !== undefined) {
        bytes.push(...(reversed ? [0x92, codes.rev, 0x12] : [0x12, codes.rev, 0x92]));
        return;
      }
      if (codes[set] === undefined) {
        set = set === 1 ? 2 : 1;
        bytes.push(SET_CODE[set]);
      }
      bytes.push(codes[set]);
    });
    return { bytes, set };
  }

  return {
    W, H, SET_CODE, specials, encodeLine,
    palette: TABLE.filter(row => !row[4]).map(row => row[0]),
    extras: TABLE.filter(row => row[4]).map(row => row[0]),
  };
})();
