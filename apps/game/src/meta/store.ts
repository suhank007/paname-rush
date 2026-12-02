import { dayKey, defaultSave, migrate, SaveSchema, type Save } from '@paname/shared';

const KEY = 'paname.save';
const OLD_SETUP_KEY = 'paname.setup'; // v1: the setup screen's choices only
const BACKUP_KEY = 'paname.save.backup';

/**
 * The player's profile in localStorage. Loads and migrates on start (v1 setup-only saves are upgraded; a corrupt or
 * newer save is copied to a backup key instead of being overwritten) and writes back on `commit()`.
 * Storage can be blocked (private mode): then the profile lives in memory for the session and nothing breaks.
 */
class Store {
  save: Save = defaultSave();
  /** What happened on load, for the UI and the tests. */
  status: 'fresh' | 'ok' | 'upgraded' | 'corrupt' | 'newer' = 'fresh';
  private writable = true;

  load(): Save {
    let text: string | null = null;
    let oldText: string | null = null;
    try {
      text = localStorage.getItem(KEY);
      oldText = text === null ? localStorage.getItem(OLD_SETUP_KEY) : null;
    } catch {
      this.writable = false;
    }
    const raw = text ?? oldText;
    let parsed: unknown = null;
    if (raw !== null) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = 'corrupt';
      }
    }
    const r = migrate(parsed);
    this.save = r.save;
    this.status = r.status;
    if ((r.status === 'corrupt' || r.status === 'newer') && raw !== null && this.writable) {
      try {
        localStorage.setItem(BACKUP_KEY, raw); // never destroy something we could not read
      } catch {
        /* nothing more to do */
      }
    }
    if (r.status === 'newer') this.writable = false; // do not overwrite a newer game's save
    return this.save;
  }

  commit(): void {
    if (!this.writable) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(SaveSchema.parse(this.save)));
    } catch {
      this.writable = false;
    }
  }

  /** Today's UTC day, from the real clock (the shared code never reads the clock itself). */
  today(): string {
    return dayKey(Date.now());
  }
}

export const store = new Store();
