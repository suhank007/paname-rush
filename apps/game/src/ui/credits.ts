import { onLangChange, t } from '../i18n/i18n';

const CSS = `
#credits { position: fixed; inset: 0; z-index: 7; display: none; place-items: center; padding: 16px; background: rgba(10,14,18,.62); backdrop-filter: blur(6px); }
#credits.show { display: grid; }
#credits .card { width: min(600px, 100%); }
#credits .sec { display: grid; gap: 4px; }
#credits .sec b { font-size: 12px; font-weight: 800; letter-spacing: .12em; opacity: .7; }
#credits .sec p { font-size: 13.5px; line-height: 1.5; opacity: .92; }
#credits a { color: var(--yellow); }
#credits .meta { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 12px; opacity: .7; }
#credits .note { font-size: 12px; line-height: 1.45; opacity: .65; }
`;

/** The credits and attribution screen: map data (ODbL), elevation (IGN, Copernicus), software licences, how the art and sound were made. */
export class CreditsPanel {
  private readonly root: HTMLElement;
  private open = false;

  constructor() {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.id = 'credits';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    document.body.appendChild(this.root);
    window.addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    onLangChange(() => this.open && this.render());
  }

  show(): void {
    this.open = true;
    this.root.classList.add('show');
    this.render();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.root.classList.remove('show');
  }

  private render(): void {
    this.root.setAttribute('aria-label', t('credits.title'));
    this.root.innerHTML = `
      <div class="card">
        <h2>${t('credits.title')}</h2>
        <div class="sec"><b>${t('credits.map.title')}</b><p>${t('credits.map.body')} <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">openstreetmap.org/copyright</a></p></div>
        <div class="sec"><b>${t('credits.elev.title')}</b><p>${t('credits.elev.body')}</p></div>
        <div class="sec"><b>${t('credits.soft.title')}</b><p>${t('credits.soft.body')} <a href="licenses.txt" target="_blank" rel="noopener">${t('credits.soft.link')}</a></p></div>
        <div class="sec"><b>${t('credits.art.title')}</b><p>${t('credits.art.body')}</p></div>
        <p class="note">${t('credits.note')}</p>
        <div class="meta"><span>${t('credits.version', { v: __APP_VERSION__ })}</span><a href="privacy.html" target="_blank" rel="noopener">${t('footer.privacy')}</a><a href="changelog.html" target="_blank" rel="noopener">${t('footer.updates')}</a><a href="about.html" target="_blank" rel="noopener">${t('footer.about')}</a><a href="support.html" target="_blank" rel="noopener">${t('footer.support')}</a></div>
        <div class="btns"><button class="btn" id="creditsBack" type="button">${t('credits.back')}</button></div>
      </div>`;
    this.root.querySelector('#creditsBack')?.addEventListener('click', () => this.close());
  }
}
