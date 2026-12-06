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
  /** The race ended because the player's car was destroyed: the card gets its own title and a line of detail, and no results table. */
  gameOver?: { title: string; detail: string };
  rows: Array<{ pos: number; name: string; you: boolean; time: string; best: string }>;
}

export interface MenuHandlers {
  onStart(opts: SetupOptions): void;
  onResume(): void;
  onRestart(): void;
  onOpenSetup(): void;
  onAgain(): void;
  onTrackChange(id: string): void;
  /** The home screen is up (the showroom shows the chosen car). */
  onSetupShown(): void;
}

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
  private readonly optionsEl = el('raceOptions');

  constructor(private readonly h: MenuHandlers) {
    this.buildChips();
    el('btnStart').addEventListener('click', () => this.start());
    el('btnRaceSetup').addEventListener('click', () => this.openOptions());
    el('btnOptionsDone').addEventListener('click', () => this.closeOptions());
    this.optionsEl.addEventListener('click', (e) => {
      if (e.target === this.optionsEl) this.closeOptions(); // a click on the dimmed backdrop
    });
    this.chips(el('optStage'), [{ value: 'paris', label: () => t('stage.paris') }], () => 'paris', () => undefined);
    el('btnResume').addEventListener('click', () => h.onResume());
    el('btnRestart').addEventListener('click', () => h.onRestart());
    el('btnPauseSetup').addEventListener('click', () => h.onOpenSetup());
    el('btnAgain').addEventListener('click', () => h.onAgain());
    el('btnFinishSetup').addEventListener('click', () => h.onOpenSetup());
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.optionsOpen) {
        e.preventDefault();
        this.closeOptions();
        return;
      }
      if (e.code !== 'Enter') return;
      if (this.optionsOpen) {
        e.preventDefault();
        this.closeOptions();
      } else if (this.setup.classList.contains('show')) {
        e.preventDefault();
        this.start();
      } else if (this.finish.classList.contains('show')) {
        e.preventDefault();
        h.onAgain();
      }
    });
  }

  /** Fills the route chips from the race routes of the stage (ids that start with world- but are not the bare city map). */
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
        this.h.onTrackChange(v); // the grid behind the menu follows
      },
    );
    this.renderers.push(caption);
    caption();
  }

  private routeIds: string[] = [];

  /** The route the stage screen is on: the chosen one, or the first when the saved track is something else. Empty until the routes are known. */
  currentRoute(): string {
    return this.routeIds.includes(this.options.track) ? this.options.track : (this.routeIds[0] ?? '');
  }

  /** One line under START RACE that says what the race will be, so the setup popup is only needed to change it. */
  private summary(): void {
    const o = this.options;
    const place = this.routeIds.length > 0 ? el('routeName').textContent : el('trackName').textContent;
    const laps = `${o.laps} ${o.laps === 1 ? t('home.lap') : t('home.laps')}`;
    el('raceSummary').textContent = [place, t(`tod.${o.tod}` as StringKey), t(`weather.${o.weather}` as StringKey), laps, t(`diff.${o.difficulty}` as StringKey)]
      .filter((x) => x && x.length > 0)
      .join(' · ');
  }

  private optionsReturn: HTMLElement | null = null;

  /** The race setup popup (route, time of day, weather and the rest). */
  openOptions(): void {
    this.optionsReturn = document.activeElement as HTMLElement | null;
    this.optionsEl.classList.add('show');
    this.optionsEl.querySelector<HTMLElement>('.chip, .btn')?.focus();
  }

  closeOptions(): void {
    if (!this.optionsOpen) return;
    this.optionsEl.classList.remove('show');
    this.save();
    this.summary();
    (this.optionsReturn ?? el('btnRaceSetup')).focus?.();
    this.optionsReturn = null;
  }

  get optionsOpen(): boolean {
    return this.optionsEl.classList.contains('show');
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
            this.summary();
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
    // world maps (ids world-*) are not classic routes: the stage's own routes are on the stage screen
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
    this.summary();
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
    document.body.classList.add('home'); // the race HUD is hidden behind the home screen
    this.h.onSetupShown();
  }

  hideSetup(): void {
    this.optionsEl.classList.remove('show');
    this.setup.classList.remove('show');
    document.body.classList.remove('home');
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
    const over = data.gameOver;
    this.finish.classList.toggle('gameover', over !== undefined);
    el('finishTitle').textContent = over ? over.title : t('finish.title');
    el('finishDetail').textContent = over ? over.detail : '';
    el('results').style.display = over ? 'none' : '';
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
