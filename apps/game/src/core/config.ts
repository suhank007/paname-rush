export type Quality = 'high' | 'low';
export type TimeOfDay = 'morning' | 'sunset' | 'night';
export type Weather = 'clear' | 'rain';

export interface GameConfig {
  quality: Quality;
  timeOfDay: TimeOfDay;
  weather: Weather;
  /** Pedestrians, weapons, melee, police (URL `action=0` turns them off). */
  action: boolean;
  /** Opt-in strong French swearing (URL `strong=1`). */
  strong: boolean;
  autopilot: boolean;
  debug: boolean;
  seed: number;
  camera: number;
  /** Track id, an arrondissement number such as "08", or null for the saved/default choice. */
  track: string | null;
  help: boolean;
  /** Look around a city map with a fly camera instead of driving (URL `fly=1`). */
  fly: boolean;
  /** Show the old arrondissement routes and race setup (URL `classic=1`). The default is the single Paris stage. */
  classic: boolean;
  /** Play the Bivonix Studios ident at the start. Off for links that go straight into a drive or a race (`start=1`, `fly=1`) and with `splash=0`. */
  splash: boolean;
  /** Skip the setup menu and start a race immediately (used by tests and quick restarts). */
  start: boolean;
  laps: 1 | 3 | 5;
  difficulty: 'easy' | 'normal' | 'hard';
  lang: string | null;
}

function detectQuality(params: URLSearchParams): Quality {
  const q = params.get('quality');
  if (q === 'high' || q === 'low') return q;
  // the saved choice from the settings screen (read directly: this runs before the profile store loads)
  try {
    const saved = (JSON.parse(localStorage.getItem('paname.save') ?? 'null') as { settings?: { quality?: string } } | null)?.settings?.quality;
    if (saved === 'high' || saved === 'low') return saved;
  } catch {
    /* storage blocked or corrupt: fall through to detection */
  }
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const small = Math.min(window.screen.width, window.screen.height) < 700;
  const cores = navigator.hardwareConcurrency || 4;
  return coarse || small || cores <= 4 ? 'low' : 'high';
}

export function readConfig(): GameConfig {
  const p = new URLSearchParams(location.search);
  const tod = p.get('tod');
  return {
    quality: detectQuality(p),
    timeOfDay: tod === 'sunset' || tod === 'night' ? tod : 'morning',
    weather: p.get('weather') === 'rain' ? 'rain' : 'clear',
    action: p.get('action') !== '0',
    strong: p.get('strong') === '1',
    autopilot: p.get('autopilot') === '1',
    debug: p.get('debug') === '1' || import.meta.env.DEV,
    seed: Number(p.get('seed') ?? 1) || 1,
    camera: Number(p.get('camera') ?? 0) || 0,
    track: p.get('track'),
    help: p.get('help') !== '0',
    fly: p.get('fly') === '1',
    classic: p.get('classic') === '1',
    splash: p.get('splash') !== '0' && p.get('start') !== '1' && p.get('fly') !== '1',
    start: p.get('start') === '1',
    laps: ((): 1 | 3 | 5 => {
      const n = Number(p.get('laps') ?? 3);
      return n === 1 || n === 5 ? n : 3;
    })(),
    difficulty: ((): 'easy' | 'normal' | 'hard' => {
      const d = p.get('difficulty');
      return d === 'easy' || d === 'hard' ? d : 'normal';
    })(),
    lang: p.get('lang'),
  };
}
