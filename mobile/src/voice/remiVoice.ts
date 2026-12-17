/**
 * Remi's speaking voice: four styles (woman / man x cheerful / normal), each
 * mapped to a real text-to-speech voice installed on the device.
 *
 * expo-speech does not report a voice's gender, so voices are classified by
 * their well-known names (iOS/macOS "Samantha", "Daniel"; Android engine codes
 * such as "en-us-x-sfg" / "en-us-x-iom"; Chrome "Google UK English Male"...).
 * When a device has no voice of one gender, Remi falls back to the default
 * voice with a clearly different pitch and says so in the picker.
 */
import * as Speech from 'expo-speech';

export type VoiceStyle = 'woman_cheerful' | 'woman_normal' | 'man_cheerful' | 'man_normal';

export const VOICE_STYLES: { style: VoiceStyle; gender: 'woman' | 'man'; mood: 'Cheerful' | 'Normal' }[] = [
  { style: 'woman_cheerful', gender: 'woman', mood: 'Cheerful' },
  { style: 'woman_normal', gender: 'woman', mood: 'Normal' },
  { style: 'man_cheerful', gender: 'man', mood: 'Cheerful' },
  { style: 'man_normal', gender: 'man', mood: 'Normal' },
];

export const DEFAULT_VOICE_STYLE: VoiceStyle = 'woman_cheerful';

/** Natural (Gemini) voice per style; must match the backend's VOICES table. */
export const NATURAL_VOICE_NAMES: Record<VoiceStyle, string> = {
  woman_cheerful: 'Zephyr',
  woman_normal: 'Callirrhoe',
  man_cheerful: 'Puck',
  man_normal: 'Achird',
};

/** What a sample sounds like in each mood. */
export const VOICE_SAMPLE: Record<'Cheerful' | 'Normal', string> = {
  Cheerful: 'Hi! I’m Remi. Time to call mom!',
  Normal: 'Hi, I’m Remi. It’s time to call mom.',
};

export type VoiceInfo = {
  identifier: string;
  name: string;
  language: string;
  quality?: string;
};

export type SpeechVoice = {
  /** Device voice identifier; undefined = the system default voice. */
  voice?: string;
  /** Shown in the picker ("Samantha"); null when the default voice is used. */
  voiceName: string | null;
  pitch: number;
  rate: number;
  /** True when no voice of this gender exists and pitch stands in for it. */
  approximate: boolean;
};

// Novelty or very robotic voices (macOS/iOS) that should never be Remi.
const EXCLUDED = new RegExp(
  [
    'albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'deranged', 'good news',
    'hysterical', 'jester', 'junior', 'organ', 'princess', 'ralph', 'superstar', 'trinoids',
    'whisper', 'wobble', 'zarvox', 'fred', 'kathy', 'eddy', 'flo', 'grandma', 'grandpa', 'reed',
    'rocko', 'sandy', 'shelley',
  ].join('|'),
  'i',
);

// Plain names match whole words; engine codes and Siri ids match anywhere.
function matcher(names: string[], codes: string[]): RegExp {
  return new RegExp(`\\b(?:${names.join('|')})\\b|${codes.join('|')}`, 'i');
}

const FEMALE = matcher(
  [
    'female', 'woman', 'samantha', 'karen', 'moira', 'tessa', 'fiona', 'victoria', 'allison',
    'ava', 'susan', 'zoe', 'kate', 'serena', 'nicky', 'veena', 'catherine', 'zira', 'hazel',
    'aria', 'jenny', 'emma', 'michelle', 'sonia', 'libby', 'natasha', 'clara', 'joanna',
    'salli', 'kimberly', 'ivy', 'kendra', 'amy', 'olivia', 'martha', 'google us english',
  ],
  [
    'siri_female', 'x-sfg', 'x-tpf', 'x-tpc', 'x-iob', 'x-iog', 'x-fis', 'x-gba', 'x-gbc',
    'x-gbg', 'x-afa', 'x-aua', 'x-auc', 'x-ahp', 'x-cxx', 'x-ena',
  ],
);

// Checked after FEMALE, so "female" never reaches the "male" word here.
const MALE = matcher(
  [
    'male', 'man', 'alex', 'daniel', 'aaron', 'arthur', 'gordon', 'oliver', 'rishi', 'tom',
    'lee', 'bruce', 'david', 'mark', 'george', 'guy', 'ryan', 'christopher', 'eric', 'matthew',
    'joey', 'justin', 'brian', 'russell',
  ],
  ['siri_male', 'x-iol', 'x-iom', 'x-tpd', 'x-gbb', 'x-gbd', 'x-rjs', 'x-aub', 'x-aud', 'x-end'],
);

export function voiceGender(voice: VoiceInfo): 'woman' | 'man' | null {
  const text = `${voice.name} ${voice.identifier}`;
  if (EXCLUDED.test(text)) return null;
  if (FEMALE.test(text)) return 'woman';
  if (MALE.test(text)) return 'man';
  return null;
}

/** Enhanced voices first, then US English, then other English. */
function rank(voice: VoiceInfo): number {
  const enhanced = voice.quality === 'Enhanced' ? 0 : 1;
  const us = voice.language.toLowerCase().replace('_', '-').startsWith('en-us') ? 0 : 1;
  return enhanced * 2 + us;
}

function displayName(voice: VoiceInfo): string {
  // "com.apple.voice.compact.en-US.Samantha" -> "Samantha"; Android names stay as they are.
  const name = voice.name || voice.identifier;
  // Web adds the language: "Daniel (English (United Kingdom))" -> "Daniel".
  return (name.split('.').pop() ?? name).replace(/\s*\(.*\)\s*$/, '');
}

const TUNING: Record<VoiceStyle, { pitch: number; rate: number; fallbackPitch: number }> = {
  woman_cheerful: { pitch: 1.2, rate: 1.08, fallbackPitch: 1.35 },
  woman_normal: { pitch: 1.0, rate: 1.0, fallbackPitch: 1.15 },
  man_cheerful: { pitch: 1.1, rate: 1.08, fallbackPitch: 0.8 },
  man_normal: { pitch: 0.95, rate: 0.97, fallbackPitch: 0.65 },
};

/**
 * Picks a distinct device voice for each style. Cheerful uses the best voice
 * of that gender and Normal the next one, so the four styles sound different
 * whenever the device has two voices per gender.
 */
export function resolveVoices(all: VoiceInfo[]): Record<VoiceStyle, SpeechVoice> {
  const english = all
    .filter((voice) => voice.language?.toLowerCase().startsWith('en'))
    .sort((a, b) => rank(a) - rank(b));
  const byGender = {
    woman: english.filter((voice) => voiceGender(voice) === 'woman'),
    man: english.filter((voice) => voiceGender(voice) === 'man'),
  };
  const result = {} as Record<VoiceStyle, SpeechVoice>;
  for (const { style, gender, mood } of VOICE_STYLES) {
    const pool = byGender[gender];
    const tuning = TUNING[style];
    const picked = mood === 'Cheerful' ? pool[0] : (pool[1] ?? pool[0]);
    result[style] = picked
      ? {
          voice: picked.identifier,
          voiceName: displayName(picked),
          pitch: tuning.pitch,
          rate: tuning.rate,
          approximate: false,
        }
      : { voiceName: null, pitch: tuning.fallbackPitch, rate: tuning.rate, approximate: true };
  }
  return result;
}

let resolved: Record<VoiceStyle, SpeechVoice> = resolveVoices([]);
let loading: Promise<Record<VoiceStyle, SpeechVoice>> | null = null;

/**
 * Loads the device voices once. Web browsers fill the list lazily, so an empty
 * answer is retried shortly and never cached.
 */
export function loadVoices(): Promise<Record<VoiceStyle, SpeechVoice>> {
  if (loading) return loading;
  if (typeof Speech.getAvailableVoicesAsync !== 'function') return Promise.resolve(resolved);
  loading = (async () => {
    let voices: VoiceInfo[] = [];
    for (let attempt = 0; attempt < 3 && voices.length === 0; attempt += 1) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 400));
      try {
        voices = (await Speech.getAvailableVoicesAsync()) as VoiceInfo[];
      } catch {
        voices = [];
      }
    }
    resolved = resolveVoices(voices);
    if (voices.length === 0) loading = null; // try again next time
    return resolved;
  })();
  return loading;
}

/** Speech options for a style, using the voices loaded so far (sync). */
export function speechOptionsFor(style: VoiceStyle): Pick<Speech.SpeechOptions, 'voice' | 'pitch' | 'rate'> {
  const { voice, pitch, rate } = resolved[style] ?? resolved[DEFAULT_VOICE_STYLE];
  return voice ? { voice, pitch, rate } : { pitch, rate };
}
