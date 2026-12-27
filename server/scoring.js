const teams = [
  ['Arjun', 'Kabir', 'Dev', 'Ishan', 'Rohan', 'Vivaan', 'Neil', 'Zaid', 'Yash', 'Om', 'Tej'],
  ['Aarav', 'Reyansh', 'Aditya', 'Farhan', 'Karan', 'Manav', 'Nikhil', 'Parth', 'Samar', 'Uday', 'Veer']
];
const fresh = (cycle, innings, target = null) =>
  ({ cycle, innings, runs: 0, wickets: 0, legal: 0, striker: 0, other: 1, target });

export function nextBall(prev, rand = Math.random) {
  let s = prev ? { ...prev } : fresh(1, 1);
  if (s.done) s = s.innings === 1 ? fresh(s.cycle, 2, s.runs + 1) : fresh(s.cycle + 1, 1);
  const over = Math.floor(s.legal / 6) + 1;
  const batter = teams[s.innings - 1][s.striker];
  const bowler = teams[2 - s.innings][10 - ((over - 1) % 5)];
  const r = rand();
  const extra = r < 0.03 ? 'wide' : r < 0.05 ? 'noball' : null;
  const wicket = !extra && r > 0.95;
  const runs = extra ? 1 : wicket ? 0 : [0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 4, 4, 6][Math.floor(rand() * 13)];
  s.runs += runs;
  if (!extra) s.legal++;
  if (wicket) { s.wickets++; s.striker = s.wickets + 1; }
  else if (!extra && runs % 2) [s.striker, s.other] = [s.other, s.striker];
  if (!extra && s.legal % 6 === 0) [s.striker, s.other] = [s.other, s.striker];
  s.done = s.wickets === 10 || s.legal === 120 || (s.target !== null && s.runs >= s.target);
  return { cycle: s.cycle, innings: s.innings, over, batter, bowler, runs, extra, wicket, state: s };
}
