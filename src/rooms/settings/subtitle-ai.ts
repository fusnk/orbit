/**
 * Settings → Subtitles → Translate subtitles with AI (off by default): the
 * service (a model server on this PC, OpenAI, Gemini or Claude), its key, the
 * model, the language to translate into, and a connection test. The player's
 * Subtitles menu then offers "Translate to…" (see player/subtitle-translate.ts).
 *
 * The key goes to Rust once and is kept in the system keychain for this
 * profile; the page can only ask whether one is saved, never read it back.
 */
import { invoke } from '@tauri-apps/api/core';
import { icon } from '../../components/icons';
import { openMenuFrom } from '../../components/menu';
import { createSwitch } from '../../components/switch';
import { createTextField } from '../../components/text-field';
import { t } from '../../i18n';
import { h } from '../../lib/dom';
import { languageFlag } from '../../lib/language-flags';
import { languageName } from '../../lib/languages';
import { LANGUAGE_CHOICES } from '../player/preferred-language';
import { AI_SUBS_ENABLED_KEY, AI_SUBS_KEY, errorMessage, parseAiSubs, type AiProvider, type AiSubs } from '../player/subtitle-translate';
import { showDependents } from './dependent-rows';
import { choices, row, save } from './playback';
import { keyField } from './typed-keys';
import { errorText } from '../../components/state-message';

const PROVIDER_NAMES: readonly (readonly [AiProvider, string])[] = [
  ['local', t('subtrans.settings.provider-local')],
  ['openai', t('subtrans.settings.provider-openai')],
  ['gemini', t('subtrans.settings.provider-gemini')],
  ['claude', t('subtrans.settings.provider-claude')],
];

/** What Rust needs to reach the service now chosen. */
const configOf = (prefs: AiSubs) => ({ provider: prefs.provider, model: prefs.models[prefs.provider], server: prefs.provider === 'local' ? prefs.server : '' });

/** The section's heading, note and rows, from the saved on/off and choices. */
export function aiTranslationSection(enabledValue: unknown, savedValue: unknown): HTMLElement[] {
  let prefs = parseAiSubs(savedValue);
  let enabled = enabledValue === true;
  const store = () => void save(AI_SUBS_KEY, prefs);
  /** The models the service listed last, for "Choose a model"; forgotten when the server or the key changes. */
  let listed: { provider: AiProvider; models: string[] } | null = null;
  /** Bumped as `listed` is forgotten, so a list asked for before then isn't kept. */
  let listing = 0;
  const forgetModels = () => {
    listed = null;
    listing++;
  };
  /** Bumped whenever the service shown changes, so a reply for an earlier choice can't redraw the key or model controls. */
  let generation = 0;
  const stillShown = (provider: AiProvider, gen: number) => gen === generation && prefs.provider === provider;

  // Provider.
  const providerRow = row(
    t('subtrans.settings.provider'),
    '',
    choices(t('subtrans.settings.provider'), PROVIDER_NAMES, prefs.provider, (provider) => {
      prefs = { ...prefs, provider };
      store();
      drawProvider();
    }),
  );

  // Local server address (Rust accepts only one on this PC, and says so if it isn't).
  const server = createTextField({ label: t('subtrans.settings.server'), placeholder: 'http://127.0.0.1:1234/v1', onSubmit: () => server.blur() });
  server.value = prefs.server;
  server.addEventListener('change', () => {
    prefs = { ...prefs, server: server.value.trim().slice(0, 200) || parseAiSubs(null).server };
    // An emptied field shows the address that's used instead.
    server.value = prefs.server;
    store();
    forgetModels();
  });
  const serverRow = row(t('subtrans.settings.server'), t('subtrans.settings.server-hint'), server);
  // The address goes under its text, at a width it's read whole at in every Look's font (beside it,
  // the field's default width cut "…1234/v1" to "…1234/v", and a wider one cut the hint's ports instead).
  serverRow.classList.add('stacked');

  // API key: write-only.
  const keyControl = h('div', { class: 'provider-key' });
  const keyMessage = h('p', { class: 'provider-message', role: 'status' });
  const keyRow = h('div', {}, row(t('subtrans.settings.key'), t('subtrans.settings.key-hint'), keyControl), keyMessage);

  function showKeySaved(provider: AiProvider): void {
    const gen = generation;
    const remove = h('button', { class: 'button danger' }, t('subtrans.settings.remove'));
    remove.addEventListener('click', () => {
      void invoke('subtrans_forget_key', { provider })
        .then(() => {
          forgetModels();
          if (!stillShown(provider, gen)) return;
          const hadFocus = keyControl.contains(document.activeElement);
          keyMessage.textContent = t('subtrans.settings.key-removed');
          showKeyEmpty(provider);
          // Remove replaced itself: focus goes on to the key field rather than the page.
          if (hadFocus) keyControl.querySelector<HTMLElement>('input')?.focus();
        })
        .catch((err: unknown) => stillShown(provider, gen) && (keyMessage.textContent = errorText(err)));
    });
    keyControl.replaceChildren(h('span', { class: 'provider-status' }, t('subtrans.settings.key-saved')), remove);
  }

  function showKeyEmpty(provider: AiProvider): void {
    const gen = generation;
    const field = createTextField({ label: t('subtrans.settings.key'), placeholder: t('subtrans.settings.key-placeholder'), onSubmit: () => void saveKey() });
    field.type = 'password';
    field.maxLength = 512;
    const button = h('button', { class: 'button primary' }, t('subtrans.settings.save'));
    button.addEventListener('click', () => void saveKey());
    keyField(field, saveKey);
    // While the key is saved, saving again (Enter, or setup's Finish) waits for the same answer. Not `disabled`:
    // disabling the focused button would drop focus to the page.
    let saving: Promise<boolean> | null = null;
    function saveKey(): Promise<boolean> {
      if (!saving && field.value.trim()) saving = keep().finally(() => (saving = null));
      return saving ?? Promise.resolve(false);
    }
    async function keep(): Promise<boolean> {
      button.setAttribute('aria-busy', 'true');
      try {
        await invoke('subtrans_set_key', { provider, key: field.value });
        forgetModels();
        field.value = '';
        if (!stillShown(provider, gen)) return true;
        const hadFocus = keyControl.contains(document.activeElement);
        keyMessage.textContent = '';
        showKeySaved(provider);
        // The field and Save are gone: focus goes to Remove rather than the page.
        if (hadFocus) keyControl.querySelector<HTMLElement>('button')?.focus();
        return true;
      } catch (err) {
        if (!stillShown(provider, gen)) return false;
        // Only Rust's `bad-key` is about the key itself; anything else (the keychain) isn't the person's typing.
        keyMessage.textContent = err === 'bad-key' ? t('subtrans.settings.key-bad') : errorText(err);
        button.removeAttribute('aria-busy');
        return false;
      }
    }
    keyControl.replaceChildren(field, button);
  }

  // Model: typed, or chosen from what the service lists.
  const model = createTextField({ label: t('subtrans.settings.model'), onSubmit: () => model.blur() });
  model.addEventListener('change', () => {
    prefs = { ...prefs, models: { ...prefs.models, [prefs.provider]: model.value.trim().slice(0, 128) || parseAiSubs(null).models[prefs.provider] } };
    model.value = prefs.models[prefs.provider];
    store();
  });
  const chooseModel = h('button', { class: 'button', 'aria-label': t('subtrans.settings.model-choose'), title: t('subtrans.settings.model-choose') }, icon('chevronDown'));
  chooseModel.addEventListener('click', () => {
    void (async () => {
      const provider = prefs.provider;
      const gen = generation;
      const models = listed?.provider === provider ? listed.models : await listModels();
      // The list came back after the service changed or Settings closed: drop it.
      if (!stillShown(provider, gen) || !chooseModel.isConnected) return;
      const items = (models ?? []).slice(0, 100).map((name) => ({
        label: name,
        action: () => {
          if (prefs.provider !== provider) return;
          prefs = { ...prefs, models: { ...prefs.models, [provider]: name } };
          model.value = name;
          store();
        },
      }));
      openMenuFrom(chooseModel, items.length ? items : [{ label: t('subtrans.settings.model-none'), action: () => {} }]);
    })();
  });
  const modelRow = row(t('subtrans.settings.model'), t('subtrans.settings.model-hint'), h('div', { class: 'provider-key' }, model, chooseModel));

  // Target language.
  const target = h('button', { class: 'button', 'aria-label': t('subtrans.settings.target') });
  const drawTarget = () => target.replaceChildren(...(prefs.target ? [languageFlag(prefs.target)] : []), prefs.target ? languageName(prefs.target) : t('subtrans.settings.target-app'), icon('chevronDown'));
  drawTarget();
  target.addEventListener('click', () =>
    openMenuFrom(
      target,
      ['', ...LANGUAGE_CHOICES].map((code) => ({
        label: code ? languageName(code) : t('subtrans.settings.target-app'),
        flag: code,
        action: () => {
          prefs = { ...prefs, target: code };
          drawTarget();
          store();
        },
      })),
    ),
  );
  const targetRow = row(t('subtrans.settings.target'), t('subtrans.settings.target-hint'), target);

  // Test connection: lists the models, which also checks the address and key; no subtitle is sent.
  const testMessage = h('p', { class: 'provider-message', role: 'status' });
  const test = h('button', { class: 'button' }, t('subtrans.settings.test'));
  // A flag rather than `disabled` while the service is asked: disabling the focused button would drop focus to the page.
  let testing = false;
  test.addEventListener('click', () => {
    if (!testing) void listModels();
  });
  const testRow = h('div', {}, row(t('subtrans.settings.test'), t('subtrans.settings.test-hint'), test), testMessage);

  async function listModels(): Promise<string[] | null> {
    const provider = prefs.provider;
    const gen = generation;
    const asked = listing;
    testing = true;
    test.setAttribute('aria-busy', 'true');
    testMessage.textContent = t('subtrans.settings.testing');
    try {
      const models = await invoke<string[]>('subtrans_models', { config: configOf(prefs) });
      if (asked === listing) listed = { provider, models };
      if (stillShown(provider, gen)) testMessage.textContent = t('subtrans.settings.test-ok', { count: models.length });
      return models;
    } catch (err) {
      // The service no longer answers as it did: its earlier list may be out of date too.
      if (asked === listing) forgetModels();
      if (stillShown(provider, gen)) testMessage.textContent = errorMessage(err) ?? '';
      return null;
    } finally {
      testing = false;
      test.removeAttribute('aria-busy');
    }
  }

  /** The rows that depend on the service chosen. */
  function drawProvider(): void {
    generation++;
    const gen = generation;
    // No controls bound to the earlier service stay usable while this one's key is looked up.
    keyControl.replaceChildren();
    const local = prefs.provider === 'local';
    serverRow.hidden = !local || !enabled;
    keyRow.hidden = local || !enabled;
    model.value = prefs.models[prefs.provider];
    testMessage.textContent = '';
    keyMessage.textContent = '';
    if (!local) {
      const provider = prefs.provider;
      void invoke<boolean>('subtrans_key_saved', { provider })
        .then((saved) => stillShown(provider, gen) && (saved ? showKeySaved(provider) : showKeyEmpty(provider)))
        .catch(() => stillShown(provider, gen) && showKeyEmpty(provider));
    }
  }

  const dependents = [providerRow, serverRow, keyRow, modelRow, targetRow, testRow];
  const toggle = createSwitch('', enabled, (on) => {
    enabled = on;
    showDependents(enabledRow, dependents, on);
    drawProvider();
    void save(AI_SUBS_ENABLED_KEY, on);
  });
  toggle.setAttribute('aria-label', t('subtrans.settings.enabled'));
  const enabledRow = row(t('subtrans.settings.enabled'), t('subtrans.settings.enabled-hint'), toggle);
  showDependents(enabledRow, dependents, enabled);
  drawProvider();

  return [
    h('h3', { class: 'settings-subheading appearance-section' }, t('subtrans.settings.heading')),
    h('p', { class: 'muted settings-intro' }, t('subtrans.settings.intro'), ' ', t('subtrans.settings.privacy-services')),
    enabledRow,
    ...dependents,
  ];
}
