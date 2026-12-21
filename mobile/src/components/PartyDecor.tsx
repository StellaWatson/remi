import { Circle, Ellipse, G, Path, Rect, Svg } from 'react-native-svg';

/**
 * Birthday decorations around Remi: confetti (Party hat style), and balloons
 * plus a cake with candles (Cake and balloons style). Same drawings as the
 * friend's web page (backend/app/routers/surprise_page.py).
 */
const OUTLINE = '#2E2633';

const BALLOON_BODY = 'M0 -34 C20 -34 30 -18 30 0 C30 20 14 36 0 40 C-14 36 -30 20 -30 0 C-30 -18 -20 -34 0 -34 Z';
const BALLOONS: { x: number; y: number; color: string }[] = [
  { x: 34, y: 44, color: '#E0405F' },
  { x: 86, y: 36, color: '#9B8CFF' },
  { x: 60, y: 70, color: '#F6C343' },
];

export function Balloons({ width = 90 }: { width?: number }) {
  return (
    <Svg width={width} height={(width * 170) / 120} viewBox="0 0 120 170">
      {BALLOONS.map(({ x, y }) => (
        <Path
          key={`s${x}`}
          d={`M${x} ${y + 44} C${x + 8} ${y + 70} 56 132 60 168`}
          fill="none"
          stroke="#3A4625"
          strokeWidth={1.6}
        />
      ))}
      {BALLOONS.map(({ x, y, color }) => (
        <G key={x} transform={`translate(${x} ${y})`}>
          <Path d={BALLOON_BODY} fill={color} stroke={OUTLINE} strokeWidth={3} strokeLinejoin="round" />
          <Ellipse cx={-11} cy={-14} rx={5} ry={10} fill="#fff" opacity={0.55} transform="rotate(-20 -11 -14)" />
          <Path d="M-5 45 L5 45 L0 39 Z" fill={color} stroke={OUTLINE} strokeWidth={2} strokeLinejoin="round" />
        </G>
      ))}
    </Svg>
  );
}

const CANDLES = [
  { x: 44, color: '#9B8CFF' },
  { x: 60, color: '#F6C343' },
  { x: 76, color: '#2D6FD1' },
];

export function Cake({ width = 96 }: { width?: number }) {
  return (
    <Svg width={width} height={width} viewBox="0 0 120 120">
      <Ellipse cx={60} cy={110} rx={56} ry={7} fill="#E6ECD3" stroke={OUTLINE} strokeWidth={2.5} />
      <Rect x={12} y={66} width={96} height={42} rx={8} fill="#F7F2E8" stroke={OUTLINE} strokeWidth={3} />
      <Path
        d="M12 76 C12 68 16 66 20 66 L100 66 C104 66 108 68 108 76 C102 76 102 86 96 86 C90 86 90 76 84 76 C78 76 78 88 72 88 C66 88 66 76 60 76 C54 76 54 86 48 86 C42 86 42 76 36 76 C30 76 30 88 24 88 C18 88 18 76 12 76 Z"
        fill="#E0405F"
        stroke={OUTLINE}
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      {[
        [30, 98, '#F6C343'],
        [50, 101, '#2D6FD1'],
        [70, 97, '#9B8CFF'],
        [90, 101, '#1F9E6B'],
      ].map(([cx, cy, fill]) => (
        <Circle key={`${cx}`} cx={cx as number} cy={cy as number} r={2.6} fill={fill as string} />
      ))}
      <Rect x={28} y={38} width={64} height={30} rx={7} fill="#F6C9D5" stroke={OUTLINE} strokeWidth={3} />
      <Path
        d="M28 46 C28 40 31 38 35 38 L85 38 C89 38 92 40 92 46 C87 46 87 54 82 54 C77 54 77 46 72 46 C67 46 67 56 62 56 C57 56 57 46 52 46 C47 46 47 54 42 54 C37 54 37 46 28 46 Z"
        fill="#FFFFFF"
        stroke={OUTLINE}
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
      {CANDLES.map(({ x, color }) => (
        <G key={x}>
          <Rect x={x - 3} y={20} width={6} height={18} rx={2} fill={color} stroke={OUTLINE} strokeWidth={2} />
          <Path
            d={`M${x} 5 C${x + 4} 11 ${x + 5} 15 ${x} 18 C${x - 5} 15 ${x - 4} 11 ${x} 5 Z`}
            fill="#F6C343"
            stroke="#E07A22"
            strokeWidth={1.5}
          />
        </G>
      ))}
    </Svg>
  );
}

const CONFETTI: [number, number, number, string][] = [
  [40, 30, 20, '#F6C343'],
  [86, 96, -30, '#E0405F'],
  [60, 140, 40, '#9B8CFF'],
  [120, 50, -10, '#2D6FD1'],
  [250, 34, 30, '#E07A22'],
  [300, 80, -40, '#F6C343'],
  [276, 130, 15, '#E0405F'],
  [328, 40, 60, '#1F9E6B'],
  [20, 100, -60, '#1F9E6B'],
  [230, 100, 50, '#9B8CFF'],
];

/** Confetti over the whole stage (358 x 176 design units, stretched to fit). */
export function Confetti() {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 358 176" preserveAspectRatio="none">
      {CONFETTI.map(([x, y, angle, color]) => (
        <Rect key={`${x}-${y}`} x={x} y={y} width={10} height={5} rx={1.5} fill={color} transform={`rotate(${angle} ${x + 5} ${y + 2})`} />
      ))}
      {[
        [70, 60, '#E07A22'],
        [200, 20, '#2D6FD1'],
        [310, 150, '#9B8CFF'],
        [150, 150, '#F6C343'],
      ].map(([cx, cy, fill]) => (
        <Circle key={`c${cx}`} cx={cx as number} cy={cy as number} r={3.5} fill={fill as string} />
      ))}
    </Svg>
  );
}
