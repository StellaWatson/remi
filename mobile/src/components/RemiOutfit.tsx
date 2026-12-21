import { Circle, Ellipse, G, LinearGradient, Path, Stop } from 'react-native-svg';

import type { ItemId } from '@/src/wardrobe/catalog';

/**
 * Wardrobe art for <Remi />, drawn in Remi's 400×570 viewBox. Each slot is its
 * own layer because they stack differently: neck wear sits under Remi's arms,
 * face and head wear on top. Strokes inherit Remi's outline group.
 */

const ATLAS_STRIPES = ['#E0336E', '#F6C343', '#2D6FD1', '#F7F2E8', '#1F9E6B'];

/** Gradient for the atlas silk scarf; render inside Remi's <Defs>. */
export function AtlasGradient({ id }: { id: string }) {
  const stops: { offset: number; color: string }[] = [];
  const bands = 12;
  for (let i = 0; i < bands; i += 1) {
    const color = ATLAS_STRIPES[i % ATLAS_STRIPES.length];
    stops.push({ offset: i / bands, color }, { offset: (i + 1) / bands - 0.012, color });
  }
  return (
    <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0.25">
      {stops.map((stop, index) => (
        <Stop key={index} offset={stop.offset} stopColor={stop.color} />
      ))}
    </LinearGradient>
  );
}

const SCARF_BAND = 'M112 290 C160 318 240 318 288 290 L292 312 C240 342 160 342 108 312 Z';
const SCARF_TAIL = 'M246 318 L262 372 L286 362 L268 312 Z';

export function NeckWear({ id, atlasId }: { id?: ItemId; atlasId: string }) {
  switch (id) {
    case 'green_scarf':
      return (
        <G>
          <Path d={SCARF_BAND} fill="#5E7620" strokeWidth={3.5} />
          <Path d={SCARF_TAIL} fill="#4A5E17" strokeWidth={3.5} />
        </G>
      );
    case 'atlas_scarf':
      return (
        <G>
          <Path d={SCARF_BAND} fill={`url(#${atlasId})`} strokeWidth={3.5} />
          <Path d={SCARF_TAIL} fill={`url(#${atlasId})`} strokeWidth={3.5} />
          <Path d="M262 372 L258 384 M272 368 L272 381 M282 364 L286 376" fill="none" stroke="#E0336E" strokeWidth={3} />
        </G>
      );
    case 'bow_tie':
      return (
        <G>
          <Path d="M200 318 L166 298 C160 310 160 326 166 338 Z" fill="#C8344B" strokeWidth={3.5} />
          <Path d="M200 318 L234 298 C240 310 240 326 234 338 Z" fill="#C8344B" strokeWidth={3.5} />
          <Ellipse cx={200} cy={318} rx={10} ry={12} fill="#A3263B" strokeWidth={3} />
        </G>
      );
    default:
      return null;
  }
}

function lensBridge(color: string) {
  return (
    <Path
      d="M188 198 C194 190 206 190 212 198 M110 196 L78 186 M290 196 L322 186"
      fill="none"
      stroke={color}
      strokeWidth={5}
    />
  );
}

function heart(cx: number, cy: number): string {
  return `M${cx} ${cy + 30} C${cx - 52} ${cy - 2} ${cx - 36} ${cy - 46} ${cx} ${cy - 20} C${cx + 36} ${cy - 46} ${cx + 52} ${cy - 2} ${cx} ${cy + 30} Z`;
}

export function FaceWear({ id }: { id?: ItemId }) {
  switch (id) {
    case 'round_glasses':
      return (
        <G>
          {[148, 252].map((cx) => (
            <Circle key={cx} cx={cx} cy={205} r={41} fill="#FFFFFF" fillOpacity={0.12} stroke="#3B2A20" strokeWidth={5} />
          ))}
          {lensBridge('#3B2A20')}
        </G>
      );
    case 'heart_glasses':
      return (
        <G>
          {[148, 252].map((cx) => (
            <G key={cx}>
              <Path d={heart(cx, 205)} fill="#E8457A" fillOpacity={0.9} strokeWidth={4} />
              <Ellipse cx={cx - 14} cy={192} rx={7} ry={4} fill="#FFFFFF" stroke="none" opacity={0.7} />
            </G>
          ))}
          {lensBridge('#2E2633')}
        </G>
      );
    default:
      return null;
  }
}

/** Head items, plus the party hat Remi wears for birthday surprises (not sold in the wardrobe). */
export function HeadWear({ id }: { id?: ItemId | 'party_hat' }) {
  switch (id) {
    case 'sprout':
      return (
        <G>
          <Path d="M200 96 L200 62" fill="none" stroke="#4F7F35" strokeWidth={5} />
          <Path d="M200 70 C184 50 160 52 156 60 C170 74 188 76 200 70 Z" fill="#6CC56B" strokeWidth={3} />
          <Path d="M200 62 C214 40 240 40 246 48 C232 64 212 68 200 62 Z" fill="#6CC56B" strokeWidth={3} />
        </G>
      );
    case 'scholar_cap':
      return (
        <G>
          <Path d="M120 112 L200 82 L280 112 L200 140 Z" fill="#2F3A1C" strokeWidth={3.5} />
          <Path d="M156 126 L156 150 C180 164 220 164 244 150 L244 126" fill="#2F3A1C" strokeWidth={3.5} />
          <Path d="M280 112 L284 160" fill="none" stroke="#E0B23A" strokeWidth={4} />
          <Circle cx={284} cy={166} r={7} fill="#E0B23A" strokeWidth={3} />
        </G>
      );
    case 'golden_crown':
      return (
        <G>
          <Path d="M140 118 L146 64 L174 94 L200 52 L226 94 L254 64 L260 118 Z" fill="#E0B23A" strokeWidth={3.5} />
          <Circle cx={200} cy={96} r={8} fill="#B4532F" strokeWidth={3} />
        </G>
      );
    case 'red_bow':
      return (
        <G>
          <Path d="M252 110 L222 90 C216 102 216 118 224 130 Z" fill="#E0405F" strokeWidth={3.5} />
          <Path d="M252 110 L282 90 C288 102 288 118 280 130 Z" fill="#E0405F" strokeWidth={3.5} />
          <Circle cx={252} cy={110} r={9} fill="#C02E4C" strokeWidth={3} />
        </G>
      );
    case 'doppi':
      return (
        <G>
          <Path d="M138 124 C170 133 230 133 262 124 L254 78 C230 70 170 70 146 78 Z" fill="#1D1D22" strokeWidth={3.5} />
          <Path d="M142 116 C175 124 225 124 258 116" fill="none" stroke="#F7F2E8" strokeWidth={3} />
          {[166, 200, 234].map((x) => (
            <Path
              key={x}
              d={`M${x - 7} 108 C${x - 11} 94 ${x + 1} 84 ${x + 9} 90 C${x + 2} 95 ${x} 101 ${x + 4} 108 Z`}
              fill="#F7F2E8"
              stroke="none"
            />
          ))}
        </G>
      );
    case 'winter_hat':
      return (
        <G>
          <Path d="M134 130 C130 64 270 64 266 130 Z" fill="#D94B4B" strokeWidth={3.5} />
          <Path d="M168 84 L168 124 M200 74 L200 124 M232 84 L232 124" fill="none" stroke="#B93A3A" strokeWidth={3} />
          <Path d="M126 122 C170 110 230 110 274 122 L274 148 C230 136 170 136 126 148 Z" fill="#F4EFE6" strokeWidth={3.5} />
          <Circle cx={200} cy={62} r={18} fill="#F4EFE6" strokeWidth={3.5} />
        </G>
      );
    case 'party_hat':
      return (
        <G>
          <Path d="M162 120 L196 26 L242 116 C216 126 186 128 162 120 Z" fill="#9B8CFF" strokeWidth={3.5} />
          <Path d="M176 82 L214 80 L222 96 L170 100 Z" fill="#F6C343" stroke="none" />
          <Path d="M186 56 L206 55 L211 66 L182 68 Z" fill="#E0405F" stroke="none" />
          <Circle cx={196} cy={24} r={12} fill="#E0405F" strokeWidth={3} />
        </G>
      );
    default:
      return null;
  }
}
