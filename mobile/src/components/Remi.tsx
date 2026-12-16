import { useId } from "react";
import { View } from "react-native";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
  Text as SvgText,
} from "react-native-svg";

export type RemiPose =
  "hello" | "listening" | "speaking" | "empty" | "sleeping";

type Props = {
  pose?: RemiPose;
  /** Rendered width in dp. Height follows the artwork's 400:570 aspect ratio. */
  size?: number;
  /** Screen-reader label. Pass null when Remi is purely decorative. */
  accessibilityLabel?: string | null;
  /**
   * Growth level from the Progress tab (1-5) adds Remi's outfit: 1 sprout,
   * 3 scarf, 4 scholar cap, 5 golden crown. 0 or unset: plain Remi.
   */
  level?: number;
};

export const REMI_ASPECT = 570 / 400;

const OUTLINE = "#2E2633";
const ACCENT = "#9B8CFF";

const EARS: Record<RemiPose, [number, number, number]> = {
  hello: [-14, 14, 1],
  listening: [-3, 3, 1.1],
  speaking: [-10, 10, 1],
  empty: [-17, 17, 1],
  sleeping: [-40, 40, 0.94],
};

const DEFAULT_LABELS: Record<RemiPose, string> = {
  hello: "Remi the rabbit waving hello",
  listening: "Remi is listening",
  speaking: "Remi is speaking",
  empty: "Remi holding a carrot. All clear",
  sleeping: "Remi is asleep",
};

const EAR_OUTER = "M-26 10 C-34 -50 -30 -120 0 -128 C30 -120 34 -50 26 10 Z";
const EAR_INNER = "M-14 2 C-20 -45 -16 -104 0 -110 C16 -104 20 -45 14 2 Z";

/**
 * Remi, the VoiceTodo mascot: a full-body chibi white rabbit drawn as vector art,
 * so it stays sharp at any size and can switch poses without image assets.
 */
export function Remi({
  pose = "hello",
  size = 200,
  accessibilityLabel,
  level = 0,
}: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const fur = `fur${uid}`;
  const eye = `eye${uid}`;
  const ear = `ear${uid}`;
  const [earL, earR, earScale] = EARS[pose];

  const eyesOpen = pose !== "sleeping";
  const mouthSmile = pose === "hello" || pose === "empty";
  const armLeftRest =
    pose === "hello" || pose === "speaking" || pose === "sleeping";
  const armsTogether = pose === "listening" || pose === "empty";

  const label =
    accessibilityLabel === undefined
      ? DEFAULT_LABELS[pose]
      : accessibilityLabel;
  const a11y = label
    ? {
        accessible: true,
        accessibilityRole: "image" as const,
        accessibilityLabel: label,
      }
    : {
        accessible: false,
        importantForAccessibility: "no-hide-descendants" as const,
      };

  // Accessibility props live on a wrapping View: react-native-svg forwards them to
  // the DOM on web, where they are not valid attributes.
  return (
    <View testID={`remi-${pose}`} {...a11y}>
      <Svg
        width={size}
        height={Math.round(size * REMI_ASPECT)}
        viewBox="0 -30 400 570"
      >
        <Defs>
          <RadialGradient id={fur} cx="42%" cy="32%" r="72%">
            <Stop offset="0" stopColor="#FFFFFF" />
            <Stop offset="0.62" stopColor="#FBF9FE" />
            <Stop offset="1" stopColor="#E2DCEE" />
          </RadialGradient>
          <RadialGradient id={eye} cx="50%" cy="38%" r="62%">
            <Stop offset="0" stopColor="#6E4535" />
            <Stop offset="0.5" stopColor="#3A241B" />
            <Stop offset="1" stopColor="#1C110D" />
          </RadialGradient>
          <LinearGradient id={ear} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#FAD0DB" />
            <Stop offset="1" stopColor="#F29BB2" />
          </LinearGradient>
        </Defs>

        <Ellipse
          cx={200}
          cy={514}
          rx={118}
          ry={13}
          fill="#000000"
          opacity={0.28}
        />

        <G
          stroke={OUTLINE}
          strokeWidth={4}
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          {/* Tail */}
          <Path
            d="M286 420 C300 404 326 410 328 430 C342 438 336 462 318 462 C310 474 286 470 284 456 Z"
            fill={`url(#${fur})`}
          />

          {/* Ears */}
          {[
            { x: 150, deg: earL, vein: "M-6 -20 C-8 -50 -6 -80 -1 -96" },
            { x: 250, deg: earR, vein: "M6 -20 C8 -50 6 -80 1 -96" },
          ].map(({ x, deg, vein }) => (
            <G
              key={x}
              transform={`translate(${x} 120) rotate(${deg}) scale(1 ${earScale})`}
            >
              <Path d={EAR_OUTER} fill={`url(#${fur})`} />
              <Path d={EAR_INNER} fill={`url(#${ear})`} stroke="none" />
              <Path
                d={vein}
                fill="none"
                stroke="#E683A0"
                strokeWidth={2.5}
                opacity={0.6}
              />
            </G>
          ))}

          {/* Body, belly, feet */}
          <Path
            d="M124 284 C86 326 80 428 110 474 C130 504 270 504 290 474 C320 428 314 326 276 284 Z"
            fill={`url(#${fur})`}
          />
          <Ellipse
            cx={200}
            cy={404}
            rx={64}
            ry={66}
            fill="#FFFFFF"
            stroke="none"
            opacity={0.95}
          />
          <Ellipse
            cx={200}
            cy={303}
            rx={92}
            ry={15}
            fill="#D9D1E8"
            stroke="none"
            opacity={0.75}
          />
          <Ellipse cx={152} cy={489} rx={42} ry={22} fill={`url(#${fur})`} />
          <Ellipse cx={248} cy={489} rx={42} ry={22} fill={`url(#${fur})`} />
          <Path
            d="M142 482 L142 494 M158 482 L158 494 M242 482 L242 494 M258 482 L258 494"
            fill="none"
            strokeWidth={3}
          />

          {/* Head and tuft */}
          <Path
            d="M200 92 C275 92 330 140 330 205 C330 270 275 305 200 305 C125 305 70 270 70 205 C70 140 125 92 200 92 Z"
            fill={`url(#${fur})`}
          />
          <Path
            d="M176 100 C180 80 190 72 196 60 C199 74 204 78 213 68 C214 82 220 92 224 100 Z"
            fill="#FFFFFF"
            stroke="none"
          />
          <Path
            d="M176 100 C180 80 190 72 196 60 C199 74 204 78 213 68 C214 82 220 92 224 100"
            fill="none"
          />
          <Path
            d="M74 236 L60 244 L78 250 M326 236 L340 244 L322 250"
            fill="#FFFFFF"
          />

          {/* Eyes */}
          {eyesOpen ? (
            <G>
              {[148, 252].map((cx) => {
                const dir = cx < 200 ? -1 : 1;
                return (
                  <G key={cx}>
                    <Ellipse
                      cx={cx}
                      cy={205}
                      rx={27}
                      ry={33}
                      fill={`url(#${eye})`}
                      strokeWidth={3}
                    />
                    <Ellipse
                      cx={cx}
                      cy={211}
                      rx={17}
                      ry={21}
                      fill="none"
                      stroke="#9A6A4E"
                      strokeWidth={2}
                      opacity={0.55}
                    />
                    <Path
                      d={`M${cx + 27 * dir} 200 C${cx + 27 * dir} 178 ${cx + 14 * dir} 171 ${cx} 171 C${cx - 14 * dir} 171 ${cx - 27 * dir} 180 ${cx - 27 * dir} 198`}
                      fill="none"
                      strokeWidth={6}
                    />
                    <Path
                      d={`M${cx + 25 * dir} 188 L${cx + 37 * dir} 181 M${cx + 27 * dir} 197 L${cx + 40 * dir} 195`}
                      fill="none"
                      strokeWidth={3.5}
                    />
                    <Circle
                      cx={cx + 10}
                      cy={192}
                      r={10}
                      fill="#FFFFFF"
                      stroke="none"
                    />
                    <Circle
                      cx={cx - 9}
                      cy={219}
                      r={4.5}
                      fill="#FFFFFF"
                      stroke="none"
                    />
                    <Circle
                      cx={cx + 13}
                      cy={214}
                      r={2.5}
                      fill="#FFFFFF"
                      stroke="none"
                      opacity={0.85}
                    />
                  </G>
                );
              })}
            </G>
          ) : (
            <Path
              d="M124 206 C132 222 164 222 172 206 M124 206 L113 201 M228 206 C236 222 268 222 276 206 M276 206 L287 201"
              fill="none"
              strokeWidth={5}
            />
          )}

          {/* Cheeks, whiskers, nose */}
          <Ellipse
            cx={112}
            cy={246}
            rx={23}
            ry={13}
            fill="#F7A1B6"
            stroke="none"
            opacity={0.55}
          />
          <Ellipse
            cx={288}
            cy={246}
            rx={23}
            ry={13}
            fill="#F7A1B6"
            stroke="none"
            opacity={0.55}
          />
          <Path
            d="M101 248 L105 241 M109 250 L113 243 M117 251 L121 244 M279 251 L283 244 M287 250 L291 243 M295 248 L299 241"
            fill="none"
            stroke="#E5748F"
            strokeWidth={2}
            opacity={0.75}
          />
          <Path
            d="M92 226 L56 219 M92 236 L54 238 M308 226 L344 219 M308 236 L346 238"
            fill="none"
            strokeWidth={2}
            opacity={0.55}
          />
          <Path
            d="M193 232 C193 227 207 227 207 232 C207 236 202 239 200 239 C198 239 193 236 193 232 Z"
            fill="#F28AA5"
            strokeWidth={2.5}
          />
          <Path d="M200 239 L200 246" fill="none" strokeWidth={3} />

          {/* Mouth */}
          {mouthSmile ? (
            <G>
              <Path
                d="M182 246 C184 274 216 274 218 246 C206 251 194 251 182 246 Z"
                fill="#8C2F45"
                strokeWidth={3}
              />
              <Path
                d="M189 262 C193 255 207 255 211 262 C207 268 193 268 189 262 Z"
                fill="#F27C98"
                stroke="none"
              />
            </G>
          ) : pose === "speaking" ? (
            <G>
              <Ellipse
                cx={200}
                cy={260}
                rx={13}
                ry={15}
                fill="#8C2F45"
                strokeWidth={3}
              />
              <Ellipse
                cx={200}
                cy={268}
                rx={8}
                ry={4.5}
                fill="#F27C98"
                stroke="none"
              />
            </G>
          ) : (
            <Path
              d="M185 245 C188 254 198 254 200 245 C202 254 212 254 215 245"
              fill="none"
              strokeWidth={3}
            />
          )}

          {/* Level outfit: scarf sits under the arms */}
          {level >= 3 ? (
            <G>
              <Path
                d="M112 290 C160 318 240 318 288 290 L292 312 C240 342 160 342 108 312 Z"
                fill="#5E7620"
                strokeWidth={3.5}
              />
              <Path d="M246 318 L262 372 L286 362 L268 312 Z" fill="#4A5E17" strokeWidth={3.5} />
            </G>
          ) : null}

          {/* Props and arms */}
          {pose === "empty" ? (
            <G>
              <Path
                d="M196 318 C188 298 196 290 201 300 C203 286 214 288 209 304 C217 296 224 305 213 318"
                fill="#6CC56B"
                strokeWidth={3}
              />
              <Path
                d="M184 322 C194 314 214 314 224 322 L207 394 C205 401 198 401 197 394 Z"
                fill="#FF9F43"
                strokeWidth={3.5}
              />
              <Path
                d="M196 342 L208 344 M199 362 L208 364 M201 380 L207 381"
                fill="none"
                stroke="#C8701F"
                strokeWidth={2.5}
              />
            </G>
          ) : null}

          {armLeftRest ? (
            <Path
              d="M134 305 C112 335 116 380 146 400 C168 408 182 392 172 378 C160 360 156 335 160 312 Z"
              fill={`url(#${fur})`}
            />
          ) : null}
          {pose === "sleeping" ? (
            <Path
              d="M266 305 C288 335 284 380 254 400 C232 408 218 392 228 378 C240 360 244 335 240 312 Z"
              fill={`url(#${fur})`}
            />
          ) : null}
          {pose === "hello" ? (
            <G>
              <Path
                d="M266 316 C300 304 324 282 338 250 C344 232 368 234 366 254 C360 290 326 326 284 342 Z"
                fill={`url(#${fur})`}
              />
              <Ellipse
                cx={353}
                cy={248}
                rx={7}
                ry={5}
                fill="#F6B3C3"
                stroke="none"
              />
              <Path
                d="M378 222 C386 232 386 246 380 256 M390 208 C402 226 402 252 392 268"
                fill="none"
                stroke={ACCENT}
                strokeWidth={4}
              />
            </G>
          ) : null}
          {armsTogether ? (
            <G>
              <Path
                d="M140 305 C125 330 140 350 175 345 C190 342 192 326 178 322 C165 318 158 312 160 304 Z"
                fill={`url(#${fur})`}
              />
              <Path
                d="M260 305 C275 330 260 350 225 345 C210 342 208 326 222 322 C235 318 242 312 240 304 Z"
                fill={`url(#${fur})`}
              />
            </G>
          ) : null}
          {pose === "speaking" ? (
            <G>
              <Path
                d="M272 318 C296 318 314 306 326 290 C334 276 356 282 350 300 C342 326 308 344 280 346 Z"
                fill={`url(#${fur})`}
              />
              <Path
                d="M50 236 C38 246 38 266 50 276 M34 224 C16 242 16 270 34 288"
                fill="none"
                stroke={ACCENT}
                strokeWidth={4}
              />
            </G>
          ) : null}

          {/* Level outfit: head wear */}
          {level === 1 ? (
            <G>
              <Path d="M200 96 L200 62" fill="none" stroke="#4F7F35" strokeWidth={5} />
              <Path d="M200 70 C184 50 160 52 156 60 C170 74 188 76 200 70 Z" fill="#6CC56B" strokeWidth={3} />
              <Path d="M200 62 C214 40 240 40 246 48 C232 64 212 68 200 62 Z" fill="#6CC56B" strokeWidth={3} />
            </G>
          ) : null}
          {level === 4 ? (
            <G>
              <Path d="M120 112 L200 82 L280 112 L200 140 Z" fill="#2F3A1C" strokeWidth={3.5} />
              <Path
                d="M156 126 L156 150 C180 164 220 164 244 150 L244 126"
                fill="#2F3A1C"
                strokeWidth={3.5}
              />
              <Path d="M280 112 L284 160" fill="none" stroke="#E0B23A" strokeWidth={4} />
              <Circle cx={284} cy={166} r={7} fill="#E0B23A" strokeWidth={3} />
            </G>
          ) : null}
          {level >= 5 ? (
            <G>
              <Path
                d="M140 118 L146 64 L174 94 L200 52 L226 94 L254 64 L260 118 Z"
                fill="#E0B23A"
                strokeWidth={3.5}
              />
              <Circle cx={200} cy={96} r={8} fill="#B4532F" strokeWidth={3} />
            </G>
          ) : null}

          {/* Sound arcs and sleep z's */}
          {pose === "listening" ? (
            <Path
              d="M300 40 C310 30 310 14 300 4 M316 54 C334 36 334 8 316 -10 M100 40 C90 30 90 14 100 4 M84 54 C66 36 66 8 84 -10"
              fill="none"
              stroke={ACCENT}
              strokeWidth={4}
            />
          ) : null}
          {pose === "sleeping" ? (
            <G stroke="none" fill={ACCENT} fontWeight="700">
              <SvgText x={300} y={40} fontSize={44}>
                z
              </SvgText>
              <SvgText x={338} y={2} fontSize={32}>
                z
              </SvgText>
              <SvgText x={366} y={-20} fontSize={22}>
                z
              </SvgText>
            </G>
          ) : null}
        </G>
      </Svg>
    </View>
  );
}
