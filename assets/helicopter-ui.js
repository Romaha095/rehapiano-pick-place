import { i18n, t } from '../js/translations.js';

/** Localize the scene preview without starting a game or connecting hardware. */
async function initializePreview() {
    const language = new URLSearchParams(window.location.search).get('lang') === 'en' ? 'en' : 'sk';
    await i18n.loadTranslations();
    i18n.setLanguage(language);
    document.documentElement.lang = language;
    document.title = `${t('helicopter.title')} | RehaPiano`;
    document.querySelectorAll('[data-i18n]').forEach((element) => {
        element.textContent = t(element.dataset.i18n);
    });

    const button = document.getElementById('motion-toggle');
    const icon = document.getElementById('motion-icon');
    let paused = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const renderMotion = () => {
        document.body.classList.toggle('motion-paused', paused);
        document.body.classList.toggle('motion-enabled', !paused);
        button.setAttribute('aria-pressed', String(paused));
        const label = t(paused ? 'helicopter.resume_motion' : 'helicopter.pause_motion');
        button.setAttribute('aria-label', label);
        button.title = label;
        icon.setAttribute('d', paused ? 'M7 4l8 6-8 6Z' : 'M7 5v10M13 5v10');
    };
    renderMotion();
    button.disabled = false;
    button.addEventListener('click', () => {
        paused = !paused;
        renderMotion();
    });
    document.querySelector('main').setAttribute('aria-busy', 'false');
}

initializePreview().catch((error) => {
    console.error('Unable to initialize scene preview:', error);
    const status = document.querySelector('.preview-status');
    status.setAttribute('role', 'alert');
    status.textContent = t('helicopter.load_error');
    document.querySelector('main').setAttribute('aria-busy', 'false');
});
