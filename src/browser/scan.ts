import type { FieldType } from '../shared/index.ts';

export interface RawField {
  handle: string; label: string; type: FieldType; required: boolean; options: string[]; current: string; context: string;
}
/** `link` goes to another page. `sends` sits in a form or right by its fields, so pressing it may send something. */
export interface RawButton { handle: string; text: string; link: boolean; sends: boolean }
export interface RawScan { fields: RawField[]; buttons: RawButton[]; password: boolean; errors: string[]; text: string }

/**
 * Runs inside the page, so it can use nothing from outside itself.
 * Reads what a person would see: visible fields, their labels and the buttons. Changes nothing but marker attributes.
 */
export function scanPage(): RawScan {
  const MARK = 'data-appaied';
  const w = window as unknown as { appaiedCount?: number };
  const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
  const visible = (el: Element): boolean => {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && style.display !== 'none' && box.right > 0;
  };
  const mark = (el: Element): string => {
    const had = el.getAttribute(MARK);
    if (had) return had;
    w.appaiedCount = (w.appaiedCount ?? 0) + 1;
    const id = `a${w.appaiedCount}`;
    el.setAttribute(MARK, id);
    return id;
  };
  const byIds = (ids: string | null): string =>
    clean((ids ?? '').split(/\s+/).map(id => (id ? document.getElementById(id)?.textContent : '')).join(' '));
  const ownText = (el: Element, skip: Element[] = []): string => {
    const copy = el.cloneNode(true) as Element;
    const originals = [...el.querySelectorAll('*')];
    const copies = [...copy.querySelectorAll('*')];
    originals.forEach((x, i) => { if (skip.includes(x)) copies[i]!.remove(); });
    // Words nobody can see, such as a closed list's "nothing found", are not part of a label. An all-hidden element keeps its words.
    if (el.getClientRects().length > 0) {
      originals.forEach((x, i) => { if (x.getClientRects().length === 0 && getComputedStyle(x).display !== 'contents') copies[i]!.remove(); });
    }
    copy.querySelectorAll('input,select,textarea,button,script,style,svg,[role=listbox],[role=option],[aria-live],[class*=placeholder],[class*=single-value],[class*=singleValue]').forEach(x => x.remove());
    return clean(copy.textContent);
  };
  const isPrompt = (s: string): boolean => /^(select|choose|please select|pick)\b.{0,20}$/i.test(s);
  const FIELD = 'input:not([aria-hidden=true]):not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]),select,textarea,[role=combobox]:not(input),button[aria-haspopup=listbox],[role=group]>button[aria-pressed]';

  const labelOf = (el: Element): string => {
    const input = el as HTMLInputElement;
    const direct = [byIds(el.getAttribute('aria-labelledby')), clean([...(input.labels ?? [])].map(l => ownText(l)).join(' ')), clean(el.getAttribute('aria-label'))].find(t => t && !isPrompt(t));
    if (direct) return direct;
    // No label in the markup: walk up while this is still the only field, and take the nearest text.
    let box = el.parentElement;
    for (let i = 0; box && i < 9; i += 1, box = box.parentElement) {
      if (box.querySelectorAll(FIELD).length > 1) break;
      const text = ownText(box);
      if (text && !isPrompt(text)) return text.slice(0, 300);
    }
    return clean(input.placeholder) || clean(input.name);
  };
  // A choice keeps its words even when they read like a hint, as in "Choose not to disclose".
  const choiceOf = (el: Element): string => clean([...((el as HTMLInputElement).labels ?? [])].map(l => ownText(l)).join(' ')) || labelOf(el) || (el as HTMLInputElement).value;
  const groupLabel = (el: Element, members: Element[]): string => {
    const group = el.closest('fieldset,[role=group],[role=radiogroup]');
    if (group && members.every(m => group.contains(m))) {
      const named = clean(group.querySelector('legend')?.textContent) || byIds(group.getAttribute('aria-labelledby')) || clean(group.getAttribute('aria-label'));
      if (named) return named;
    }
    let box: Element | null = el.parentElement;
    while (box && !members.every(m => box!.contains(m))) box = box.parentElement;
    const labels = members.flatMap(m => [...((m as HTMLInputElement).labels ?? [])]).filter(l => !members.every(m => l.contains(m)));
    const optionTexts = members.filter(m => !((m as HTMLInputElement).labels ?? []).length).map(labelOf);
    for (let i = 0; box && i < 3; i += 1, box = box.parentElement) {
      const text = optionTexts.reduce((t, o) => t.replace(o, ' '), ownText(box, labels));
      if (clean(text)) return clean(text).slice(0, 300);
    }
    return clean((el as HTMLInputElement).name);
  };
  const contextOf = (el: Element): string => {
    let box = el.parentElement;
    let text = '';
    for (let i = 0; box && i < 5; i += 1, box = box.parentElement) {
      if (box.tagName === 'FORM' || box.tagName === 'BODY') break;
      const next = clean((box as HTMLElement).innerText);
      if (box.querySelectorAll(FIELD).length > 1 && text) break;
      text = next || text;
    }
    return text.slice(0, 6000);
  };
  // Some sites draw the star with their styles, so it isn't in the label's words.
  const starDrawn = (members: Element[]): boolean => {
    let box = members[0]!.parentElement;
    for (let i = 0; box && i < 5; i += 1, box = box.parentElement) {
      if ([...box.querySelectorAll(FIELD)].some(f => !members.includes(f) && visible(f))) return false;
      if ([...box.querySelectorAll('label,legend')].some(l => /[*✱]/.test(getComputedStyle(l, '::after').content + getComputedStyle(l, '::before').content))) return true;
    }
    return false;
  };
  const requiredOf = (el: Element, label: string): boolean =>
    (el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true'
    || el.closest('fieldset,[role=group],[role=radiogroup]')?.getAttribute('aria-required') === 'true'
    || /[*✱]\s*$|\(required\)/i.test(label);
  const tidy = (label: string): string => clean(label.replace(/[*✱]|\((required|optional)\)/gi, ' '));

  const dialogs = [...document.querySelectorAll('[role=dialog],[aria-modal=true],dialog[open]')]
    .filter(d => visible(d) && [...d.querySelectorAll('button,input[type=submit]')].some(b => /submit|review|next|continue/i.test(clean(b.textContent) || clean(b.getAttribute('aria-label')) || (b as HTMLInputElement).value))
      && (d.querySelector(FIELD) !== null || /application/i.test(clean(d.textContent))));
  const root: Element = dialogs.at(-1) ?? document.body;

  const fields: RawField[] = [];
  let password = false;
  const seen = new Set<Element>();
  const all = [...root.querySelectorAll(FIELD)];
  for (const el of all) {
    if (seen.has(el)) continue;
    seen.add(el);
    const input = el as HTMLInputElement;
    const kind = el.tagName === 'INPUT' ? input.type : '';
    if (kind === 'password') { password ||= visible(el); continue; }
    if (kind === 'search' || input.disabled || el.closest('[aria-hidden=true],nav,footer,header[role=banner],[role=search]')) continue;

    if (el.matches('[role=group]>button[aria-pressed]')) {
      const members = [...el.parentElement!.children].filter(b => b.matches('button[aria-pressed]') && visible(b));
      members.forEach(m => seen.add(m));
      const options = members.map(m => clean(m.textContent));
      if (!options.some(o => /^yes\b/i.test(o)) || !options.some(o => /^no\b/i.test(o))) continue; // Other buttons that stay pressed, such as Bold, are not questions.
      const label = groupLabel(el, members);
      fields.push({
        handle: members.map(mark).join(','), label: tidy(label), type: 'radio', required: requiredOf(el, label) || starDrawn(members), options,
        current: members.flatMap((m, i) => (m.getAttribute('aria-pressed') === 'true' ? [options[i]!] : [])).join('\n'), context: contextOf(el),
      });
      continue;
    }
    if (kind === 'radio' || kind === 'checkbox') {
      const group = input.closest('fieldset,[role=group],[role=radiogroup]');
      const members = all.filter(o => (o as HTMLInputElement).type === kind && !(o as HTMLInputElement).disabled
        && (o === el || (input.name !== '' && (o as HTMLInputElement).name === input.name) || (group !== null && o.closest('fieldset,[role=group],[role=radiogroup]') === group)));
      members.forEach(m => seen.add(m));
      if (!members.some(m => visible(m) || [...((m as HTMLInputElement).labels ?? [])].some(visible))) continue;
      const single = kind === 'checkbox' && members.length === 1;
      const label = single ? labelOf(el) : groupLabel(el, members);
      members.forEach(mark);
      const options = single ? [] : members.map(choiceOf);
      const chosen = members.flatMap((m, i) => ((m as HTMLInputElement).checked ? [single ? 'Yes' : options[i]!] : []));
      fields.push({
        handle: members.map(mark).join(','), label: tidy(label), type: kind === 'radio' ? 'radio' : single ? 'checkbox' : 'checkboxes',
        required: members.some(m => requiredOf(m, label)) || starDrawn(members), options, current: chosen.join('\n'), context: contextOf(el),
      });
      continue;
    }

    const label = labelOf(el);
    const required = requiredOf(el, label) || starDrawn([el]);
    if (kind === 'file') {
      const box = el.closest('[class*=file],[class*=upload],[role=group],fieldset,.field') ?? el.parentElement;
      const name = clean(`${byIds(box?.getAttribute('aria-labelledby') ?? null)} ${label} ${input.id} ${input.name}`);
      const starred = /[*✱]/.test(name) || /[*✱]/.test(clean(box?.textContent).slice(0, 80));
      fields.push({ handle: mark(el), label: /resume|résumé|\bcv\b|curriculum/i.test(name) && !/cover/i.test(name) ? 'Resume' : /cover/i.test(name) ? 'Cover letter' : tidy(name.replace(/\S+\.(pdf|docx?)\b/gi, ' ')), type: 'file', required: required || starred, options: [], current: input.files?.[0]?.name ?? '', context: '' });
      continue;
    }
    if (!visible(el)) continue;
    const base = { handle: mark(el), label: tidy(label), required, context: contextOf(el) };
    if (el.tagName === 'SELECT') {
      const select = el as HTMLSelectElement;
      const real = [...select.options].filter(o => o.value !== '' && !/^(select|choose|please|--|-)/i.test(clean(o.textContent)));
      const now = select.selectedOptions[0];
      fields.push({ ...base, type: 'select', options: real.map(o => clean(o.textContent)), current: now && real.includes(now) ? clean(now.textContent) : '' });
    } else if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') {
      const text = clean(el.textContent);
      fields.push({ ...base, type: 'combobox', options: [], current: /^(select|choose|$)/i.test(text) ? '' : text });
    } else if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup') === 'listbox' || el.getAttribute('aria-autocomplete') === 'list') {
      const shown = clean(el.closest('[class*=control]')?.querySelector('[class*=single-value],[class*=singleValue]')?.textContent);
      fields.push({ ...base, type: 'combobox', options: [], current: shown || input.value });
    } else {
      // Some sites build their own list of places under a plain box, and accept only a place picked from it.
      const picks = el.tagName === 'INPUT' && kind === 'text' && /location|city|town/i.test(label) && el.parentElement?.querySelector('[class*=dropdown],[class*=autocomplete],[class*=suggest],[class*=typeahead]') != null;
      if (picks) { fields.push({ ...base, type: 'combobox', options: [], current: input.value }); continue; }
      const type: FieldType = el.tagName === 'TEXTAREA' ? 'textarea' : kind === 'date' ? 'date' : kind === 'number' ? 'number' : 'text';
      fields.push({ ...base, type, options: [], current: input.value });
    }
  }

  const buttons = [...root.querySelectorAll('button,input[type=submit],input[type=button],a[role=button],a[href]')]
    .filter(b => visible(b) && !b.matches('[role=group]>button[aria-pressed]') && !b.closest('nav,footer,[role=search]') && !(b as HTMLButtonElement).disabled && b.getAttribute('aria-disabled') !== 'true')
    .map(b => ({ el: b, text: clean((b as HTMLElement).innerText) || clean((b as HTMLInputElement).value) || clean(b.getAttribute('aria-label')) }))
    .filter(b => b.text !== '' && b.text.length < 60)
    .map(b => {
      const link = b.el.tagName === 'A' && !/^(#|javascript:|$)/i.test(b.el.getAttribute('href') ?? '');
      let near = b.el.closest('form') !== null;
      for (let box = b.el.parentElement, i = 0; !near && box && i < 4 && !/^(BODY|MAIN)$/.test(box.tagName); i += 1, box = box.parentElement) near = box.querySelector(FIELD) !== null;
      return { handle: mark(b.el), text: b.text, link, sends: !link && near };
    });
  const errors = [...root.querySelectorAll('[role=alert],[aria-live=assertive],.error,[class*=error-message],[class*=errorMessage],[id$=-error]')]
    .filter(visible).map(e => clean(e.textContent)).filter(t => t && t.length < 300);
  return { fields, buttons, password, errors: [...new Set(errors)], text: clean(document.body.innerText).slice(0, 8000) };
}
