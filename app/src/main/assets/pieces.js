// Built-in piano pieces (public-domain scores, plus one original) and the builder that turns a score into tiles.
// Notation: NOTE[+NOTE][/length in units]; "r" is a rest; length carries over; "|" checks bar length.
const PIECES = [
  { id: 'first-snow', title: 'First Snow', by: 'Frostkeys', bpm: 76, upq: 4, bar: 16, parts: [
    { grid: 2, soft: 1, r: 'E5/6 D5/2 C5/8 | B4/6 C5/2 A4/8 | C5/6 D5/2 E5/8 | D5/6 C5/2 B4/8', l: 'A2/2 E3 A3 B3 C4 B3 A3 E3 | F2 C3 F3 G3 A3 G3 F3 C3 | C3 G3 C4 D4 E4 D4 C4 G3 | G2 D3 G3 A3 B3 A3 G3 D3' },
    { grid: 2, r: 'E5/4 A5/2 G5 E5/4 D5/2 C5 | A5/4 G5/2 E5 C5/8 | G5/4 E5/2 D5 E5/4 G5/2 E5 | D5/4 B4/2 D5 B4/8', l: 'A2/2 E3 A3 E3 C4 A3 E3 A3 | F2 C3 F3 C3 A3 F3 C3 F3 | C3 G3 C4 G3 E4 C4 G3 C4 | G2 D3 G3 D3 B3 G3 D3 G3' },
    { grid: 2, r: 'E5+A5/4 E5+C6/2 D5+B5 C5+A5/4 B4+G5/2 A4+E5 | A4+F5/4 A4+E5/2 A4+C5 F4+A4/8 | G4+E5/4 G4+D5/2 E4+C5 G4+D5/4 G4+E5/4 | D5+G5/6 B4+D5/2 G#4+E5/8', l: 'A2/2 E3 A3 E3 C4 A3 E3 C3 | F2 C3 F3 C3 A3 F3 C3 A2 | C3 G3 C4 G3 E4 C4 G3 E3 | G2 D3 G3 D3 E3 B3 E3 G#3' },
    { grid: 1, loud: 1, r: 'A5/1 E5 C5 E5 A5 E5 B5 E5 C6 B5 A5 E5 G5 E5 C5 E5 | F5 C5 A4 C5 F5 C5 G5 C5 A5 G5 F5 C5 E5 C5 A4 C5 | E5 C5 G4 C5 E5 C5 F5 C5 G5 F5 E5 C5 D5 C5 G4 C5 | D5 B4 G4 B4 D5 G5 B5 G5 E5 B4 G#4 B4 E5 G#5 B5 E6', l: 'A2/4 E3 A3 E3 | F2 C3 F3 C3 | C3 G3 C4 G3 | G2 D3 E2 B2' },
    { grid: 1, loud: 1, r: 'C6/1 A5 E5 A5 C6 A5 D6 A5 E6 D6 C6 A5 B5 A5 E5 A5 | A5 F5 C5 F5 A5 F5 B5 F5 C6 B5 A5 F5 G5 F5 C5 F5 | G5 E5 C5 E5 G5 E5 A5 E5 B5 A5 G5 E5 D5 E5 G5 C6 | B5 G5 D5 G5 B5 G5 D6 G5 E6/4 D6/2 B5', l: 'A2/2 E3 C4 E3 A2 E3 C4 E3 | F2 C3 A3 C3 F2 C3 A3 C3 | C3 G3 E4 G3 C3 G3 E4 G3 | G2 D3 B3 D3 E2 B2 G#3 B2' },
    { grid: 2, soft: 1, r: 'C5+E5/8 B4+D5 | A4+C5/16 | G4+E5/8 F#4+D5 | E4+A4+C5/16', l: 'A2/2 E3 A3 E3 G2 D3 G3 D3 | F2 C3 F3 A3 C4 A3 F3 C3 | C3 G3 C4 G3 D3 A3 D4 A3 | A1+A2/16' } ] },
  { id: 'canon', title: 'Canon in D', by: 'Pachelbel', bpm: 60, upq: 4, bar: 16, parts: [
    { grid: 2, soft: 1, r: 'F#5/8 E5 | D5 C#5 | B4 A4 | B4 C#5', l: '@' },
    { grid: 2, r: 'D5+F#5/8 C#5+E5 | B4+D5 A4+C#5 | G4+B4 F#4+A4 | G4+B4 A4+C#5', l: '@' },
    { grid: 2, r: 'D5/4 F#5 A5 G5 | F#5 D5 F#5 E5 | D5 B4 D5 A5 | G5 B5 A5 G5', l: '@' },
    { grid: 2, r: 'F#5/2 D5 E5 C#6 D6 F#5 A5 G5 | F#5 D5 F#5 E5 D5 C#5 D5 A4 | G4 G5 F#5 E5 F#5 A5 G5 F#5 | B5 G5 E5 G5 A5 G5 F#5 E5', l: 'D3/8 A2 | B2 F#2 | G2 D2 | G2 A2' },
    { grid: 1, loud: 1, r: 'A5/2 F#5/1 G5 A5/2 F#5/1 G5 A5 A4 B4 C#5 D5 E5 F#5 G5 | F#5/2 D5/1 E5 F#5/2 F#4/1 G4 A4 B4 A4 G4 A4 F#4 G4 A4 | G4/2 B4/1 A4 G4/2 F#4/1 E4 F#4 E4 D4 E4 F#4 G4 A4 B4 | G4/2 B4/1 A4 B4/2 C#5/1 D5 A4 B4 C#5 D5 E5 F#5 G5 A5', l: 'D3/8 A2 | B2 F#2 | G2 D2 | G2 A2' },
    { grid: 1, loud: 1, r: 'A5/2 F#5/1 G5 A5/2 F#5/1 G5 A5 A4 B4 C#5 D5 E5 F#5 G5 | F#5/2 D5/1 E5 F#5/2 F#4/1 G4 A4 B4 A4 G4 A4 F#4 G4 A4 | G4/2 B4/1 A4 G4/2 F#4/1 E4 F#4 E4 D4 E4 F#4 G4 A4 B4 | G4/2 B4/1 A4 B4/2 C#5/1 D5 A4 B4 C#5 D5 E5 F#5 G5 A5', l: '@' },
    { grid: 2, r: 'F#5+A5/4 D5+F#5/2 E5+G5 C#5+E5/8 | D5+F#5/4 B4+D5/2 C#5+E5 A4+C#5/8 | B4+D5/4 G4+B4/2 A4+C#5 F#4+A4/8 | G4+B4/4 B4+D5 A4+C#5/8', l: '@' },
    { grid: 2, soft: 1, r: 'D5+F#5+A5/16', l: 'D2/2 A2 D3 F#3 A3/8' } ],
    ground: 'D3/2 A3 D4 F#4 A2 E3 A3 C#4 | B2 F#3 B3 D4 F#2 C#3 F#3 A3 | G2 D3 G3 B3 D2 A2 D3 F#3 | G2 D3 G3 B3 A2 E3 A3 C#4' },
  { id: 'elise', title: 'Für Elise', by: 'Beethoven', bpm: 70, upq: 4, bar: 6, parts: [
    { grid: 1, free: 1, r: 'E5/1 D#5', l: 'r/2' },
    { grid: 1, r: '%A A4/4 E5/1 D#5 | %A A4/2 r/1 B4 C5 D5', l: '%a A2/1 E3 A3 r/3 | %a A2/1 E3 A3 r/3' },
    { grid: 1, loud: 1, r: 'E5/3 G4/1 F5 E5 | D5/3 F4/1 E5 D5 | C5/3 E4/1 D5 C5 | B4/2 r/1 E4 E5 r | r E5 E6 r r D#5 | E5 r r D#5 E5 D#5 | %A A4/2 r/1 B4 C5 D5', l: 'C3/1 G3 C4 r/3 | G2/1 G3 B3 r/3 | A2/1 E3 A3 r/3 | E2/1 E3 r/4 | r/6 | r/6 | %a A2/1 E3 A3 r/3' },
    { grid: 1, loud: 1, r: 'E5/3 G4/1 F5 E5 | D5/3 F4/1 E5 D5 | C5/3 E4/1 D5 C5 | B4/2 r/1 E4 E5 r | r E5 E6 r r D#5 | E5 r r D#5 E5 D#5 | %A A4/6', l: 'C3/1 G3 C4 r/3 | G2/1 G3 B3 r/3 | A2/1 E3 A3 r/3 | E2/1 E3 r/4 | r/6 | r/6 | %a A2/1 E3 A3 r/3' } ],
    mac: { A: 'E5/1 D#5 E5 B4 D5 C5 | A4/2 r/1 C4 E4 A4 | B4/2 r/1 E4 G#4 B4 | C5/2 r/1 E4 E5 D#5 | E5 D#5 E5 B4 D5 C5 | A4/2 r/1 C4 E4 A4 | B4/2 r/1 E4 C5 B4 |', a: 'r/6 | A2/1 E3 A3 r/3 | E2/1 E3 G#3 r/3 | A2/1 E3 A3 r/3 | r/6 | A2/1 E3 A3 r/3 | E2/1 E3 G#3 r/3 |' } },
  { id: 'jingle', title: 'Jingle Bells', by: 'Pierpont', bpm: 196, upq: 2, bar: 8, parts: [
    { grid: 2, r: 'D4/2 B4 A4 G4 | D4/6 D4/1 D4 | D4/2 B4 A4 G4 | E4/8 | E4/2 C5 B4 A4 | F#4/8 | D5/2 D5 C5 A4 | B4/8', l: 'G2/4 D3 | G2 D3 | G2 D3 | C3 G3 | A2 E3 | D3 A3 | D3 F#3 | G2 D3' },
    { grid: 2, r: 'D4/2 B4 A4 G4 | D4/8 | D4/2 B4 A4 G4 | E4/6 E4/2 | E4 C5 B4 A4 | D5 D5 D5 D5 | E5 D5 C5 A4 | G4/4 D5', l: 'G2/2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | C3 E3+G3 G2 E3+G3 | A2 C4+E4 E3 C4+E4 | D3 F#3+A3 A2 F#3+A3 | D3 F#3+C4 A2 F#3+C4 | G2 B3+D4 D3/4' },
    { grid: 2, loud: 1, r: 'B4/2 B4 B4/4 | B4/2 B4 B4/4 | B4/2 D5 G4/3 A4/1 | B4/8 | C5/2 C5 C5/3 C5/1 | C5/2 B4 B4 B4/1 B4 | B4/2 A4 A4 B4 | A4/4 D5', l: 'G2/2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | C3 E3+G3 G2 E3+G3 | G2 B3+D4 D3 B3+D4 | A2 C#4+E4 E3 C#4+G4 | D3 F#3+A3 A2 F#3+C4' },
    { grid: 2, loud: 1, r: 'G4+B4/2 G4+B4 G4+B4/4 | G4+B4/2 G4+B4 G4+B4/4 | B4/2 D5 G4/3 A4/1 | G4+B4/8 | C5/2 C5 C5/3 C5/1 | C5/2 B4 B4 B4/1 B4 | F#4+D5/2 F#4+D5 E4+C5 D4+A4 | B3+G4/8', l: 'G2/2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | C3 E3+G3 G2 E3+G3 | G2 B3+D4 D3 B3+D4 | D3 F#3+C4 A2 F#3+C4 | G2/4 G1' },
    { grid: 2, loud: 1, r: 'B4/1 D5 B4 D5 B4 G4 D5 G5 | B4 D5 B4 D5 B4 G4 D5 G5 | B4 D5 D5 G5 G4 B4 A4 D5 | B4 A4 G4 A4 B4 D5 G5 B5 | C5 E5 C5 E5 C5 G5 C5 E5 | C5 E5 B4 D5 B4 G4 B4 D5 | B4 D5 A4 C#5 A4 E5 B4 E5 | A4 F#4 A4 C5 D5 F#5 A5 D6', l: 'G2/2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | C3 E3+G3 G2 E3+G3 | G2 B3+D4 D3 B3+D4 | A2 C#4+E4 E3 C#4+G4 | D3 F#3+A3 A2 F#3+C4' },
    { grid: 2, loud: 1, r: 'B4/1 D5 B4 D5 B4 G4 D5 G5 | B4 D5 B4 D5 B4 G4 D5 G5 | B4 D5 D5 G5 G4 B4 A4 D5 | B4 A4 G4 A4 B4 D5 G5 B5 | C5 E5 C5 E5 C5 G5 C5 E5 | C5 E5 B4 D5 B4 G4 B4 D5 | D5 F#5 D5 A5 C5 F#5 A4 D5 | G4+B4+G5/8', l: 'G2/2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | G2 B3+D4 D3 B3+D4 | C3 E3+G3 G2 E3+G3 | G2 B3+D4 D3 B3+D4 | D3 F#3+C4 A2 F#3+C4 | G2/4 G1' } ] },
  { id: 'mountain', title: 'Hall of the Mountain King', by: 'Grieg', bpm: 132, upq: 2, bar: 8, parts: [
    { grid: 1, soft: 1, r: '%A %A', l: '%x %x', tr: 12 }, { grid: 1, tempo: 1.05, r: '%B %B', l: '%y %y', tr: 12 }, { grid: 1, tempo: 1.12, r: '%A %A', l: '%p %p', tr: 24 },
    { grid: 1, tempo: 1.18, r: '%B %B', l: '%q %q', tr: 24 }, { grid: 1, tempo: 1.26, loud: 1, r: '%A %A', l: '%p %p', tr: 24, oct: 1 }, { grid: 1, tempo: 1.34, loud: 1, r: '%B %B', l: '%q %q', tr: 24, oct: 1 },
    { grid: 1, tempo: 1.44, loud: 1, r: '%A %A', l: '%p %p', tr: 24, oct: 1 }, { grid: 2, tempo: 1.3, loud: 1, r: 'B4+D5+F#5+B5/2 r r r | B4+D5+F#5+B5 r r r | B4+D5+F#5+B5/2 r B4+D5+F#5+B5 r | B4+D5+F#5+B5/8', l: 'B1+B2/2 r r r | B1+B2 r r r | B1+B2/2 r B1+B2 r | B1+B2/8' } ],
    mac: { A: 'B2/1 C#3 D3 E3 F#3 D3 F#3/2 | F3/1 C#3 F3/2 E3/1 C3 E3/2 | B2/1 C#3 D3 E3 F#3 D3 F#3 B3 | A3 F#3 D3 F#3 A3/4 |', B: 'F#3/1 G#3 A#3 B3 C#4 A#3 C#4/2 | D4/1 A#3 D4/2 C#4/1 A#3 C#4/2 | F#3/1 G#3 A#3 B3 C#4 A#3 C#4/2 | D4/1 A#3 D4/2 C#4/4 |',
      x: 'B1/4 F#2 | B1 F#2 | B1 F#2 | D2 A2 |', y: 'F#2/4 C#3 | F#2 C#3 | F#2 C#3 | F#2 C#3 |', p: 'B1/2 F#3+B3 F#2 F#3+B3 | B1 F3+B3 C2 E3+C4 | B1 F#3+B3 F#2 F#3+B3 | D2 F#3+A3 A2 F#3+A3 |', q: 'F#2/2 A#3+C#4 C#3 A#3+C#4 | F#2 A#3+D4 C#3 A#3+C#4 | F#2 A#3+C#4 C#3 A#3+C#4 | F#2 A#3+D4 C#3 A#3+C#4 |' } },
  { id: 'turkish', title: 'Turkish March', by: 'Mozart', bpm: 80, upq: 4, bar: 8, parts: [
    { grid: 1, free: 1, r: 'B4/1 A4 G#4 A4', l: 'r/4' },
    { grid: 1, r: '%A E5/4 B4/1 A4 G#4 A4 | %A E5/4 E5/2 F5', l: '%a E3/4 r | %a E3/4 r' },
    { grid: 1, r: '%B B4/4 B4/1 A4 G#4 A4 | %C A4/4 E5/2 F5', l: '%b E3/4 r | %c A2/4 r' },
    { grid: 1, r: '%B B4/4 B4/1 A4 G#4 A4 | %C A4/4 A4+A5/2 B4+B5', l: '%b E3/4 r | %c A2/4 r' },
    { grid: 1, loud: 1, r: '%D A4+A5/4 A4+A5/2 B4+B5 | %D A4+A5/4 B4/1 A4 G#4 A4', l: '%d A2/2 C#4+E4 r/4 | %d A2/2 C#4+E4 r/4' },
    { grid: 1, loud: 1, r: '%A E5/4 B4/1 A4 G#4 A4 | %C A4/4 A4+C5+E5+A5', l: '%a E3/4 r | %c A2/4 A1+A2' } ],
    mac: { A: 'C5/4 D5/1 C5 B4 C5 | E5/4 F5/1 E5 D#5 E5 | B5 A5 G#5 A5 B5 A5 G#5 A5 | C6/4 A5/2 C6 | B5/2 F#5+A5 E5+G5 F#5+A5 | B5 F#5+A5 E5+G5 F#5+A5 | B5 F#5+A5 E5+G5 D#5+F#5 |', a: 'A3/2 C4+E4 C4+E4 C4+E4 | A3 C4+E4 C4+E4 C4+E4 | A3 C4+E4 A3 C4+E4 | A3 C4+E4 C4+E4 C4+E4 | E3 B3+E4 B3+E4 B3+E4 | E3 B3+E4 B3+E4 B3+E4 | E3 B3+E4 B2 B3 |',
      B: 'G5/2 G5 A5/1 G5 F5 E5 | D5/4 E5/2 F5 | G5 G5 A5/1 G5 F5 E5 | D5/4 C5/2 D5 | E5 E5 F5/1 E5 D5 C5 | B4/4 C5/2 D5 | E5 E5 F5/1 E5 D5 C5 |', b: 'C3/2 C4 E3 E4 | G3/4 r | C3/2 C4 E3 E4 | G3/4 r | A2/2 A3 C3 C4 | E3/4 r | A2/2 A3 C3 C4 |',
      C: 'C5/4 D5/1 C5 B4 C5 | E5/4 F5/1 E5 D#5 E5 | B5 A5 G#5 A5 B5 A5 G#5 A5 | C6/4 A5/2 B5 | C6 B5 A5 G#5 | A5 E5 F5 D5 | C5/4 B4/3 A4/1 |', c: 'A3/2 C4+E4 C4+E4 C4+E4 | A3 C4+E4 C4+E4 C4+E4 | A3 C4+E4 A3 C4+E4 | F3 A3+D#4 A3+D#4 A3+D#4 | E3 A3+E4 D3 F3+B3 | C3 E3+A3 D3 F3+B3 | E3 A3+C4 E3 G#3+B3 |',
      D: 'C#5+C#6/4 A4+A5/2 B4+B5 | C#5+C#6 B4+B5 A4+A5 G#4+G#5 | F#4+F#5 G#4+G#5 A4+A5 B4+B5 | G#4+G#5 E4+E5 A4+A5 B4+B5 | C#5+C#6/4 A4+A5/2 B4+B5 | C#5+C#6 B4+B5 A4+A5 G#4+G#5 | F#4+F#5 B4+B5 G#4+G#5 E4+E5 |', d: 'A2/2 C#4+E4 A2 C#4+E4 | A2 C#4+E4 A2 C#4+E4 | D3 F#3+A3 D3 F#3+A3 | E3 G#3+B3 E3 G#3+B3 | A2 C#4+E4 A2 C#4+E4 | A2 C#4+E4 A2 C#4+E4 | D3 F#3+B3 E3 G#3+D4 |' } },
  { id: 'silent', title: 'Silent Night', by: 'Gruber', bpm: 104, upq: 2, bar: 6, parts: [
    { grid: 1, soft: 1, r: '%A', l: '%a' }, { grid: 1, r: '%B', l: '%b' }, { grid: 1, r: '%C', l: '%c' },
    { grid: 1, loud: 1, r: '%A', l: '%a' }, { grid: 1, loud: 1, r: '%B', l: '%b' }, { grid: 1, r: '%C', l: '%c' } ],
    mac: { A: 'G4/3 A4/1 G4/2 | E4/6 | G4/3 A4/1 G4/2 | E4/6 | D5/4 D5/2 | B4/6 | C5/4 C5/2 | G4/6 |', a: 'C3/1 G3 C4 E4 C4 G3 | C3 G3 C4 E4 C4 G3 | C3 G3 C4 E4 C4 G3 | C3 G3 C4 E4 C4 G3 | G2 D3 G3 B3 G3 D3 | G2 D3 G3 B3 G3 D3 | C3 G3 C4 E4 C4 G3 | C3 G3 C4 E4 C4 G3 |',
      B: 'A4/4 A4/2 | C5/3 B4/1 A4/2 | G4/3 A4/1 G4/2 | E4/6 | A4/4 A4/2 | C5/3 B4/1 A4/2 | G4/3 A4/1 G4/2 | E4/6 |', b: 'F2/1 C3 F3 A3 F3 C3 | F2 C3 F3 A3 F3 C3 | C3 G3 C4 E4 C4 G3 | C3 G3 C4 E4 C4 G3 | F2 C3 F3 A3 F3 C3 | F2 C3 F3 A3 F3 C3 | C3 G3 C4 E4 C4 G3 | C3 G3 C4 E4 C4 G3 |',
      C: 'D5/4 D5/2 | F5/3 D5/1 B4/2 | C5/6 | E5/6 | C5/3 G4/1 E4/2 | G4/3 F4/1 D4/2 | C4/6 | C4/6 |', c: 'G2/1 D3 G3 B3 G3 D3 | G2 D3 G3 B3 G3 D3 | C3 G3 C4 E4 C4 G3 | C3 G3 C4 E4 C4 G3 | C3 G3 C4 E4 C4 G3 | G2 D3 G3 B3 G3 D3 | C3 G3 C4 E4 G4 C5 | E5/6 |' } },
  { id: 'ode', title: 'Ode to Joy', by: 'Beethoven', bpm: 120, upq: 2, bar: 8, parts: [
    { grid: 2, soft: 1, r: '%A %E | %A %F', l: 'D3/8 | A2 | D3 | A2 | D3 | A2 | D3 | A2/4 D3' }, { grid: 2, r: '%B %A %F', l: 'A2/4 A3 | A2 A3 | A2 A3 | E3 A2 | D3 A3 | A2 A3 | D3 F#3 | A2 D3' },
    { grid: 1, loud: 1, r: '%A %E | %A %F', l: '%v %v' }, { grid: 1, loud: 1, r: '%B %A %F', l: '%w %v' } ],
    mac: { A: 'F#5/2 F#5 G5 A5 | A5 G5 F#5 E5 | D5 D5 E5 F#5 |', E: 'F#5/3 E5/1 E5/4', F: 'E5/3 D5/1 D5/4', B: 'E5/2 E5 F#5 D5 | E5 F#5/1 G5 F#5/2 D5 | E5 F#5/1 G5 F#5/2 E5 | D5 E5 A4/4 |',
      v: 'D3/1 A3 F#3 A3 D3 A3 F#3 A3 | A2 A3 E3 A3 A2 A3 E3 A3 | D3 A3 F#3 A3 D3 A3 F#3 A3 | A2 A3 E3 A3 A2 A3 E3 A3 |', w: 'A2/1 A3 E3 A3 D3 A3 F#3 A3 | A2 A3 E3 A3 D3 A3 F#3 A3 | A2 A3 E3 A3 D3 A3 F#3 A3 | E3 B3 G#3 B3 A2 A3 E3 A3 |' } },
  { id: 'star', title: 'Little Star', by: 'Traditional', bpm: 108, upq: 2, bar: 8, parts: [
    { grid: 2, soft: 1, r: '%A %B %A', l: '%a %b %a' }, { grid: 1, r: '%A', l: '%v' }, { grid: 1, r: '%B', l: '%w' }, { grid: 1, loud: 1, r: '%X', l: '%a' } ],
    mac: { A: 'C5/2 C5 G5 G5 | A5 A5 G5/4 | F5/2 F5 E5 E5 | D5 D5 C5/4 |', B: 'G5/2 G5 F5 F5 | E5 E5 D5/4 | G5/2 G5 F5 F5 | E5 E5 D5/4 |', a: 'C3/4 E3 | F3 E3 | D3 C3 | G2 C3 |', b: 'E3/4 D3 | C3 G2 | E3 D3 | C3 G2 |',
      v: 'C3/1 G3 E3 G3 C3 G3 E3 G3 | F3 A3 C4 A3 C3 G3 E3 G3 | D3 B3 G3 B3 C3 G3 E3 G3 | G2 F3 B2 F3 C3 G3 E3 G3 |', w: 'C3/1 G3 E3 G3 G2 F3 B2 F3 | C3 G3 E3 G3 G2 D3 B2 D3 | C3 G3 E3 G3 G2 F3 B2 F3 | C3 G3 E3 G3 G2 D3 B2 D3 |',
      X: 'C5/1 B4 C5 E5 G5 F#5 G5 E5 | A5 G#5 A5 C6 G5 E5 C5 G4 | F5 E5 F5 A5 E5 D5 E5 G5 | D5 C5 D5 B4 C5/4 |' } }
];
PIECES.sort((a, b) => ['first-snow', 'star', 'silent', 'canon', 'ode', 'jingle', 'elise', 'turkish', 'mountain'].indexOf(a.id) - ['first-snow', 'star', 'silent', 'canon', 'ode', 'jingle', 'elise', 'turkish', 'mountain'].indexOf(b.id));
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midiOf = s => { const m = /^([A-G])(#|b)?(\d)$/.exec(s); if (!m) throw new Error('bad note ' + s); return NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (+m[3] + 1); };
function voice(text, mac, bar, warn) { // -> [{u, d, n:[midi]}], total
  text = text.replace(/%(\w)/g, (_, k) => mac[k]); const out = []; let u = 0, last = 1, start = 0;
  for (const tk of text.trim().split(/\s+/)) {
    if (tk === '|') { if (u !== start) { if (bar && (u - start) % bar) warn(`bar ends at ${u - start} of ${bar}: …${text.slice(0, 40)}`); start = u; } continue; }
    const [n, d] = tk.split('/'); if (d) last = +d; if (n !== 'r') out.push({ u, d: last, n: n.split('+').map(midiOf) }); u += last;
  }
  return [out, u];
}
// Score -> { rows:[{t,d}], notes:[{r,len,lanes,ev:[[dt,midi,vel,dur]],sub}], dur }   (t and d in seconds at normal speed)
function buildPiece(p, seed = 5) {
  let sd = seed; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647, warn = m => console.warn(p.id, m), rows = [], notes = []; let time = 0;
  const lane = laner(rnd);
  for (const pt of p.parts) {
    const us = 60 / (p.bpm * (pt.tempo || 1)) / p.upq, bar = pt.free ? 0 : p.bar, [R, ru] = voice(pt.r, p.mac || {}, bar, warn), [L, lu] = voice(pt.l === '@' ? p.ground : pt.l, p.mac || {}, bar, warn);
    if (ru !== lu) warn(`hands differ ${ru}/${lu} in ${pt.r.slice(0, 30)}`);
    if (pt.tr) R.forEach(e => e.n = e.n.map(x => x + pt.tr)); if (pt.oct) R.forEach(e => e.n = [e.n[0], e.n[0] - 12]);
    const g = pt.grid, nr = Math.ceil(ru / g), r0 = rows.length, vR = pt.soft ? .50 : pt.loud ? .86 : .70, vL = pt.soft ? .30 : pt.loud ? .50 : .40;
    for (let i = 0; i < nr; i++) rows.push({ t: time + i * g * us, d: g * us });
    const at = Array.from({ length: nr }, () => ({ r: [], l: [] })); R.forEach(e => at[Math.floor(e.u / g)].r.push(e)); L.forEach(e => at[Math.floor(e.u / g)].l.push(e));
    const ev = (e, base, v) => e.n.map((m, k) => [(e.u - base) * us, m, v * (k && v > .45 ? .85 : 1), Math.max(e.d * us, .16)]);
    for (let i = 0; i < nr; i++) {
      const a = at[i]; if (!a.r.length && !a.l.length) continue;
      const base = i * g, main = a.r[a.r.length - 1], sus = main ? Math.floor((main.u + main.d - base) / g + 1e-6) : 1; let len = 1;
      while (i + len < nr && !at[i + len].r.length && !at[i + len].l.length) len++;                       // nothing else sounds: natural long note
      const free = len; if (main && sus >= 3 && a.r.length === 1) { let k = 1; while (k < sus && i + k < nr && !at[i + k].r.length) k++; len = Math.max(free, Math.min(k, 8)); }   // melody holds over the left hand
      const e = []; a.r.forEach(x => e.push(...ev(x, base, vR))); a.l.forEach(x => e.push(...ev(x, base, main ? vL : vL * 1.35)));
      if (len > free) for (let k = 1; k < len; k++) at[i + k].l.forEach(x => e.push(...ev(x, base, vL)));
      const top = Math.max(...(main ? main.n : a.l[0].n)), bn = main ? Math.floor(main.u / p.bar) : 0, dbl = main && len === 1 && rows[r0 + i].d > .18 && (main.n.length > 1 ? main.u % (p.bar / 2) === 0 || main.n.length > 2 : pt.loud && a.l.length > 0 && main.u % p.bar === 0 && bn % 2 === 1);
      const n = { r: r0 + i, len: len >= 2 ? len : 1, ev: e.sort((x, y) => x[0] - y[0]), m: top }; n.lanes = lane(n, dbl, rows[r0 + i].d * n.len); notes.push(n); if (len > free) i += len - 1;
    }
    time += ru * us;
  }
  return { rows, notes, dur: time };
}
// Lane choice: follow the melody's contour, never repeat a lane straight away, alternate hands when it gets fast.
function laner(rnd) {
  const hist = []; let prev = [-1], busy = 0;
  return (n, dbl, dt) => {
    hist.push(n.m); if (hist.length > 14) hist.shift(); const lo = Math.min(...hist), hi = Math.max(...hist), want = hi > lo ? (n.m - lo) / (hi - lo) * 3 : 1.5; let best = 0, bs = 1e9;
    for (let l = 0; l < 4; l++) { let c = Math.abs(l - want) + rnd() * 1.5; if (prev.includes(l)) c += 9; if (busy < .24 && prev.length === 1 && (l < 2) === (prev[0] < 2)) c += 1.6; if (c < bs) { bs = c; best = l; } }
    const out = [best]; if (dbl) { const o = best < 2 ? [2, 3] : [0, 1], f = o.filter(l => !prev.includes(l)); out.push((f.length ? f : o)[Math.floor(rnd() * (f.length || 2))]); }
    prev = out; busy = dt; return out;
  };
}
if (typeof module !== 'undefined') module.exports = { PIECES, buildPiece, laner, midiOf };
