import type { Difficulty } from '@paname/shared';
import type { TimeOfDay, Weather } from '../core/config';
import { getLang, ordinal, setLang, t, type Lang, type StringKey } from '../i18n/i18n';
import { store } from '../meta/store';

export interface TrackEntry {
  id: string;
  arrondissement: number;
  names: { en: string; fr: string };
  /** Length of the lap in metres (the stage routes), so the menu can suggest how many laps. */
  lengthM?: number;
}

export interface SetupOptions {
  /** Track id; empty until the track list has loaded. */
  track: string;
  laps: 1 | 3 | 5;
  difficulty: Difficulty;
  tod: TimeOfDay;
  weather: Weather;
  /** Pedestrians, cartoon weapons, melee and police. */
  action: boolean;
  /** Opt-in strong French swearing in shouts (never slurs). */
  strong: boolean;
}

export interface AwardView {
  lines: Array<{ label: string; points: number; daily?: boolean }>;
  total: number;
  balance: number;
}

export interface FinishData {
  award?: AwardView;
  headline: string;
  rows: Array<{ pos: number; name: string; you: boolean; time: string; best: string }>;
}

export interface MenuHandlers {
  onStart(opts: SetupOptions): void;
  onResume(): void;
  onRestart(): void;
  onOpenSetup(): void;
  onAgain(): void;
  onTrackChange(id: string): void;
  onOpenGarage(): void;
  /** Free roam: drive anywhere in the stage. */
  onRoam(): void;
  /** A different start point was chosen on the stage screen. */
  onSpawn(label: string): void;
}

const PLACES: Record<string, { en: string; fr: string }> = {
  'notre-dame': { en: 'Notre-Dame', fr: 'Notre-Dame' },
  louvre: { en: 'Louvre', fr: 'Louvre' },
  eiffel: { en: 'Eiffel Tower', fr: 'Tour Eiffel' },
  concorde: { en: 'Concorde', fr: 'Concorde' },
  opera: { en: 'Opéra', fr: 'Opéra' },
  arc: { en: 'Arc de Triomphe', fr: 'Arc de Triomphe' },
  'sacre-coeur': { en: 'Sacré-Cœur', fr: 'Sacré-Cœur' },
  pantheon: { en: 'Panthéon', fr: 'Panthéon' },
  luxembourg: { en: 'Luxembourg', fr: 'Luxembourg' },
};
const placeName = (id: string): string => PLACES[id]?.[getLang()] ?? id;

const DEFAULTS: SetupOptions = { track: '', laps: 3, difficulty: 'normal', tod: 'morning', weather: 'clear', action: true, strong: true };

function el<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`Menu element #${id} is missing from index.html`);
  return e as T;
}

function loadOptions(): SetupOptions {
  return { ...DEFAULTS, ...store.load().setup };
}

/** Setup, pause and finish overlays. Pure DOM; the Game owns what the buttons do. */
export class Menus {
  options: SetupOptions = loadOptions();
  private finishBuilder: (() => FinishData) | null = null;
  private readonly setup = el('setup');
  private readonly pause = el('pause');
  private readonly finish = el('finish');

  constructor(private readonly h: MenuHandlers) {
    this.buildChips();
    el('btnStart').addEventListener('click', () => this.start());
    el('btnRoam').addEventListener('click', () => {
      this.save();
      h.onRoam();
    });
    this.chips(el('optStage'), [{ value: 'paris', label: () => t('stage.paris') }], () => 'paris', () => undefined);
    // free roam or the Grand Prix: the screen shows the options of the one chosen
    this.chips(
      el('optMode'),
      (['race', 'roam'] as const).map((m) => ({ value: m, label: () => t(`mode.${m}` as StringKey) })),
      () => this.mode,
      (v) => {
        this.mode = v;
        this.setup.dataset['mode'] = v;
      },
    );
    this.setup.dataset['mode'] = this.mode;
    el('btnGarage').addEventListener('click', () => h.onOpenGarage());
    el('btnResume').addEventListener('click', () => h.onResume());
    el('btnRestart').addEventListener('click', () => h.onRestart());
    el('btnPauseSetup').addEventListener('click', () => h.onOpenSetup());
    el('btnAgain').addEventListener('click', () => h.onAgain());
    el('btnFinishSetup').addEventListener('click', () => h.onOpenSetup());
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Enter') return;
      if (this.setup.classList.contains('show')) {
        e.preventDefault();
        if (document.body.classList.contains('classic') || this.mode === 'race') this.start();
        else if (!el('btnRoam').hidden) {
          this.save();
          h.onRoam();
        }
      } else if (this.finish.classList.contains('show')) {
        e.preventDefault();
        h.onAgain();
      }
    });
  }

  /** 'race' (a Grand Prix on a route through the stage) or 'roam' (drive anywhere). The Grand Prix is what the game opens on; chosen on the stage screen, not saved. */
  mode: 'roam' | 'race' = 'race';

  /** Fills the route chips from the race routes of the stage (ids that start with world- but are not the free-roam map itself). */
  setRoutes(list: TrackEntry[]): void {
    const routes = list.filter((tr) => tr.id.startsWith('world-') && tr.id !== 'world-paris' && tr.id !== 'world-centre');
    this.routeIds = routes.map((r) => r.id);
    // the chip shows the chosen route, or the first when the saved track is something else (a classic route, a link): that one is what START RACE uses
    const current = (): string => (this.routeIds.includes(this.options.track) ? this.options.track : (this.routeIds[0] ?? ''));
    const caption = (): void => {
      el('routeName').textContent = routes.find((r) => r.id === current())?.names[getLang()] ?? '';
    };
    this.chips(
      el('optRoute'),
      routes.map((r) => ({ value: r.id, label: () => r.names[getLang()] })),
      current,
      (v) => {
        this.options.track = v;
        // a long route is one lap; a short one is three
        this.options.laps = (routes.find((r) => r.id === v)?.lengthM ?? 0) > 8000 ? 1 : 3;
        this.renderers.forEach((r) => r());
      },
    );
    this.renderers.push(caption);
    caption();
  }

  private routeIds: string[] = [];

  /** The place the car starts at in free roam (a landmark label from the map); not persisted. */
  spawn = '';

  /** Fills the "start at" chips from the map's list of start points. */
  setSpawns(labels: string[]): void {
    if (!labels.includes(this.spawn)) this.spawn = labels[0] ?? '';
    this.chips(
      el('optSpawn'),
      labels.map((l) => ({ value: l, label: () => placeName(l) })),
      () => this.spawn,
      (v) => {
        this.spawn = v;
        this.h.onSpawn(v);
      },
    );
  }

  /** Shows the "explore Paris" button only when the game has a city map to drive in. */
  setRoamAvailable(on: boolean): void {
    el('btnRoam').hidden = !on;
  }

  private start(): void {
    // on the stage screen a race is always on one of the stage's routes
    if (!document.body.classList.contains('classic') && this.routeIds.length > 0 && !this.routeIds.includes(this.options.track)) this.options.track = this.routeIds[0]!;
    this.save();
    this.h.onStart({ ...this.options });
  }

  private save(): void {
    store.save.setup = { ...this.options };
    store.commit();
  }

  private chips<T extends string | number>(
    box: HTMLElement,
    items: ReadonlyArray<{ value: T; label: () => string }>,
    get: () => T,
    set: (v: T) => void,
  ): void {
    const render = (): void => {
      box.replaceChildren(
        ...items.map((it) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = it.value === get() ? 'chip on' : 'chip';
          b.textContent = it.label();
          b.dataset['value'] = String(it.value);
          b.addEventListener('click', () => {
            set(it.value);
            render();
          });
          return b;
        }),
      );
    };
    render();
    this.renderers.push(render);
  }

  private readonly renderers: Array<() => void> = [];

  /** Called once the list of available tracks has loaded. */
  setTracks(list: TrackEntry[]): void {
    if (!list.some((t) => t.id === this.options.track)) this.options.track = (list.find((t) => t.arrondissement > 0) ?? list[0])?.id ?? '';
    // one compact button per route: 1er, 2e … 20e (a second route in the same arrondissement is marked II); the name of the
    // chosen one is shown underneath. The hand-built test circuit only appears in debug builds.
    // world maps (Paname World bakes, ids world-*) are not routes: they are reached by URL until the free-roam menu exists
    const shown = list.filter((tr) => !tr.id.startsWith('world-') && (tr.arrondissement > 0 || new URLSearchParams(location.search).get('debug') === '1'));
    const seen = new Map<number, number>();
    const label = new Map<string, string>();
    for (const tr of shown) {
      const n = (seen.get(tr.arrondissement) ?? 0) + 1;
      seen.set(tr.arrondissement, n);
      label.set(tr.id, n > 1 ? ' ' + 'I'.repeat(n) : '');
    }
    const caption = (): void => {
      const cur = shown.find((tr) => tr.id === this.options.track);
      el('trackName').textContent = cur ? (cur.arrondissement > 0 ? `${ordinal(cur.arrondissement)} · ` : '') + cur.names[getLang()] : '';
    };
    this.chips(
      el('optTrack'),
      shown.map((tr) => ({ value: tr.id, label: () => (tr.arrondissement > 0 ? `${ordinal(tr.arrondissement)}${label.get(tr.id)}` : 'TEST') })),
      () => this.options.track,
      (v) => {
        this.options.track = v;
        this.h.onTrackChange(v);
        caption();
      },
    );
    this.renderers.push(caption);
    caption();
  }

  private buildChips(): void {
    this.chips(el('optLaps'), ([1, 3, 5] as const).map((n) => ({ value: n, label: () => String(n) })), () => this.options.laps, (v) => (this.options.laps = v));
    this.chips(
      el('optDiff'),
      (['easy', 'normal', 'hard'] as const).map((d) => ({ value: d, label: () => t(`diff.${d}` as StringKey) })),
      () => this.options.difficulty,
      (v) => (this.options.difficulty = v),
    );
    this.chips(
      el('optTod'),
      (['morning', 'sunset', 'night'] as const).map((d) => ({ value: d, label: () => t(`tod.${d}` as StringKey) })),
      () => this.options.tod,
      (v) => (this.options.tod = v),
    );
    this.chips(
      el('optWeather'),
      (['clear', 'rain'] as const).map((w) => ({ value: w, label: () => t(`weather.${w}` as StringKey) })),
      () => this.options.weather,
      (v) => {
        this.options.weather = v;
        hint();
      },
    );
    const hint = (): void => {
      el('weatherHint').textContent = this.options.weather === 'rain' ? t('weather.hint.rain') : '';
    };
    this.renderers.push(hint);
    hint();
    this.chips(
      el('optAction'),
      ([true, false] as const).map((on) => ({ value: on ? 'on' : 'off', label: () => t(on ? 'action.on' : 'action.off') })),
      () => (this.options.action ? 'on' : 'off'),
      (v) => (this.options.action = v === 'on'),
    );
    this.chips(
      el('optInsults'),
      (['family', 'strong'] as const).map((k) => ({ value: k, label: () => t(`insults.${k}` as StringKey) })),
      () => (this.options.strong ? 'strong' : 'family'),
      (v) => {
        this.options.strong = v === 'strong';
        insultHint();
      },
    );
    const insultHint = (): void => {
      el('insultHint').textContent = this.options.strong ? t('insults.hint.strong') : t('action.hint');
    };
    this.renderers.push(insultHint);
    insultHint();
    // every language switch (setup, pause and finish screens) stays in sync
    const langRenderers: Array<() => void> = [];
    document.querySelectorAll<HTMLElement>('[data-langswitch]').forEach((box) => {
      this.chips<Lang>(
        box,
        [
          { value: 'en', label: () => 'ENGLISH' },
          { value: 'fr', label: () => 'FRANÇAIS' },
        ],
        () => getLang(),
        (v) => setLang(v),
      );
      langRenderers.push(this.renderers[this.renderers.length - 1]!);
    });
  }

  /** Re-renders everything that contains translated text. */
  refreshLanguage(): void {
    for (const r of this.renderers) r();
    if (this.finishBuilder && this.finish.classList.contains('show')) this.renderFinish(this.finishBuilder());
  }

  get overlayOpen(): boolean {
    return [this.setup, this.pause, this.finish].some((o) => o.classList.contains('show'));
  }

  showSetup(): void {
    this.pause.classList.remove('show');
    this.finish.classList.remove('show');
    this.refreshLanguage();
    this.setup.classList.add('show');
  }

  hideSetup(): void {
    this.setup.classList.remove('show');
  }

  showPause(): void {
    this.pause.classList.add('show');
  }

  hidePause(): void {
    this.pause.classList.remove('show');
  }

  get pauseOpen(): boolean {
    return this.pause.classList.contains('show');
  }

  showFinish(builder: () => FinishData): void {
    this.finishBuilder = builder;
    this.renderFinish(builder());
    this.finish.classList.add('show');
  }

  hideFinish(): void {
    this.finish.classList.remove('show');
  }

  /** Points balance and today's challenge on the setup card. */
  setProfile(points: number, daily: { text: string; reward: string; done: boolean; streak: string }): void {
    el('pPoints').textContent = t('profile.points', { n: points });
    const d = el('pDaily');
    d.classList.toggle('done', daily.done);
    d.innerHTML = '';
    const head = document.createElement('b');
    head.textContent = `${t('daily.title')} · ${daily.done ? t('daily.done') : daily.reward}${daily.streak ? ' · ' + daily.streak : ''}`;
    d.append(head, document.createTextNode(daily.text));
  }

  private renderFinish(data: FinishData): void {
    el('headline').textContent = data.headline;
    const award = el('award');
    award.replaceChildren();
    award.style.display = data.award ? '' : 'none';
    if (data.award) {
      const row = (cls: string, label: string, value: string): void => {
        const r = document.createElement('div');
        r.className = `row ${cls}`;
        const a = document.createElement('span');
        a.textContent = label;
        const b = document.createElement('span');
        b.textContent = value;
        r.append(a, b);
        award.appendChild(r);
      };
      for (const l of data.award.lines) row(l.daily ? 'daily' : '', l.label, `+${l.points}`);
      row('total', t('award.title'), `+${data.award.total}`);
      row('', t('award.balance'), t('profile.points', { n: data.award.balance }));
    }
    const table = el<HTMLTableElement>('results');
    const head = document.createElement('tr');
    for (const key of ['finish.pos', 'finish.racer', 'finish.time', 'finish.best'] as const) {
      const th = document.createElement('th');
      th.textContent = t(key);
      head.appendChild(th);
    }
    const rows = data.rows.map((r) => {
      const tr = document.createElement('tr');
      if (r.you) tr.className = 'you';
      const cells: Array<[string, string]> = [
        ['pos', String(r.pos)],
        ['', r.name],
        ['', r.time],
        ['', r.best],
      ];
      for (const [cls, text] of cells) {
        const td = document.createElement('td');
        if (cls) td.className = cls;
        td.textContent = text;
        tr.appendChild(td);
      }
      return tr;
    });
    table.replaceChildren(head, ...rows);
  }
}
