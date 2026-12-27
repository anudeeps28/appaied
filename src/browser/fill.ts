import type { Frame, Locator } from 'playwright-core';
import type { FormField } from '../shared/index.ts';
import { matchOption, samePlace } from './rules.ts';

const WAIT = { timeout: 6000 };
const at = (frame: Frame, handle: string): Locator => frame.locator(`[data-appaied="${handle}"]`).first();

async function openOptions(frame: Frame, field: FormField): Promise<{ texts: string[]; list: Locator }> {
  const box = at(frame, field.handle);
  await box.click(WAIT);
  const owned = await box.getAttribute('aria-controls') ?? await box.getAttribute('aria-owns');
  const list = owned ? frame.locator(`[id="${owned}"] [role=option]`) : frame.locator('[role=option]:visible');
  await list.first().waitFor({ state: 'visible', timeout: 1500 }).catch(() => undefined);
  const any = await list.count() ? list : frame.locator('[role=option]:visible');
  const texts = (await any.allInnerTexts()).map(t => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { texts, list: any };
}

/** Opens a dropdown just to read its choices, then closes it. */
export async function readOptions(frame: Frame, field: FormField): Promise<string[]> {
  try {
    const { texts } = await openOptions(frame, field);
    await at(frame, field.handle).press('Escape', WAIT);
    return texts.some(t => /no options|loading/i.test(t)) ? [] : texts;
  } catch {
    return []; // It is then treated as a type-and-pick field.
  }
}

async function fillCombobox(frame: Frame, field: FormField, text: string): Promise<boolean> {
  const value = text.replace(/\s+/g, ' ').trim(); // A line break would press Enter, and Enter can send a form.
  const box = at(frame, field.handle);
  const choose = async (): Promise<boolean> => {
    const { texts, list } = await openOptions(frame, field);
    const match = matchOption(texts, value);
    if (!match) return false;
    await list.nth(texts.indexOf(match)).click(WAIT);
    return true;
  };
  if (await choose()) return true;
  if (!(await box.evaluate(el => el.tagName === 'INPUT'))) return false;
  const marked = await box.getAttribute('role') === 'combobox' || await box.getAttribute('aria-autocomplete') !== null || await box.getAttribute('aria-haspopup') !== null;
  await box.fill('', WAIT);
  await box.pressSequentially(value, { delay: 15, timeout: 15_000 }); // Some lists only open for real key presses.
  // A list that isn't marked as one is found by its place under the box.
  const options = marked ? frame.locator('[role=option]:visible')
    : box.locator('xpath=..').locator('[class*=dropdown] *:visible, [class*=autocomplete] *:visible, [class*=suggest] *:visible, [class*=typeahead] *:visible');
  // Places are looked up while typing. Take the one with all the typed words, or the same town written another way.
  for (let i = 0; i < 24; i += 1) {
    const texts = (await options.allTextContents()).map(t => t.replace(/\s+/g, ' ').trim());
    const words = value.toLowerCase().split(/[,\s]+/).filter(Boolean);
    const all = marked ? texts.findIndex(t => words.every(word => t.toLowerCase().includes(word))) : -1;
    const index = all >= 0 ? all : texts.findIndex(t => samePlace(t, value));
    if (index >= 0) { await options.nth(index).click(WAIT); return true; }
    await frame.page().waitForTimeout(250);
  }
  if (!marked) return false; // Typed words alone are refused later, so the person picks.
  return (await box.getAttribute('aria-autocomplete')) !== 'list' && (await box.inputValue()) === value;
}

/** A choice can be a real box, or a button that stays pressed. */
const isOn = (box: Locator): Promise<boolean> => box.evaluate(el => (el.tagName === 'BUTTON' ? el.getAttribute('aria-pressed') === 'true' : (el as HTMLInputElement).checked));

async function setChecked(frame: Frame, handle: string, on: boolean): Promise<void> {
  const box = at(frame, handle);
  if (await isOn(box) === on) return;
  if (await box.evaluate(el => el.tagName === 'BUTTON')) { await box.click(WAIT); await frame.page().waitForTimeout(100); return; }
  if (await box.isVisible()) await box.setChecked(on, { ...WAIT, force: true });
  else await box.evaluate((el: HTMLInputElement) => (el.labels?.[0] ?? el).click()); // Styled boxes hide the real input.
  if ((await box.isChecked()) !== on) await box.evaluate((el: HTMLInputElement) => el.click());
}

/** Empties a field the site filled in itself. Some choices cannot be undone; the caller checks afterwards. */
export async function clearField(frame: Frame, field: FormField): Promise<void> {
  const box = at(frame, field.handle);
  switch (field.type) {
    case 'text': case 'textarea': case 'number': case 'date': await box.fill('', WAIT); await box.blur(); return;
    case 'checkbox': case 'checkboxes': for (const handle of field.handle.split(',')) await setChecked(frame, handle, false); return;
    case 'select': {
      const index = await box.evaluate((el: HTMLSelectElement) => [...el.options].findIndex(o => o.value === '' && !o.disabled));
      if (index >= 0) await box.selectOption({ index }, WAIT);
      return;
    }
    default: return;
  }
}

/** Types one answer. Returns false when the field did not take it, so it can be handed to the person. */
export async function fillField(frame: Frame, field: FormField, value: string): Promise<boolean> {
  const handles = field.handle.split(',');
  switch (field.type) {
    case 'text': case 'textarea': case 'number': case 'date': {
      const box = at(frame, field.handle);
      if ((await box.inputValue()) === value) return true;
      await box.fill(value, WAIT);
      await box.blur();
      return (await box.inputValue()) !== '';
    }
    case 'select': {
      const match = matchOption(field.options, value);
      if (!match) return false;
      const box = at(frame, field.handle);
      const index = await box.evaluate((el: HTMLSelectElement, text) => [...el.options].findIndex(o => (o.textContent ?? '').replace(/\s+/g, ' ').trim() === text), match);
      await box.selectOption({ index }, WAIT);
      return true;
    }
    case 'combobox': return fillCombobox(frame, field, value);
    case 'file': await at(frame, field.handle).setInputFiles(value, WAIT); return true;
    case 'checkbox':
      await setChecked(frame, field.handle, value === 'Yes');
      return at(frame, field.handle).isChecked().then(on => on === (value === 'Yes'));
    case 'radio': {
      const match = matchOption(field.options, value);
      const handle = match === undefined ? undefined : handles[field.options.indexOf(match)];
      if (!handle) return false;
      await setChecked(frame, handle, true);
      return isOn(at(frame, handle));
    }
    case 'checkboxes': {
      const wanted = value.split('\n').map(v => matchOption(field.options, v)).filter(v => v !== undefined);
      for (const [i, handle] of handles.entries()) await setChecked(frame, handle, wanted.includes(field.options[i]!));
      return wanted.length > 0;
    }
  }
}
