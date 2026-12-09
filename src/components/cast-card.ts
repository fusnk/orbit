/**
 * A title's people as round cards: TMDB's cast with photos and characters,
 * or a name alone (initials on a tinted circle). The title page's Cast row
 * and the player's About sheet draw the same cards (styles in detail.css).
 */
import { fallbackHue } from '../catalog/titles';
import type { CastMember } from '../catalog/tmdb';
import { locale, t } from '../i18n';
import { h } from '../lib/dom';
import { artImage, withHue } from './cards';

/** A cast member from TMDB: photo (or initials), name and character; opens their page. */
export function castCard(member: CastMember, onOpen: () => void): HTMLElement {
  // The initials stay under the photo, so one that fails to load (and is removed) leaves them rather than an empty circle.
  const photo = castMember(member.name).firstElementChild as HTMLElement;
  if (member.photo) {
    photo.classList.add('has-photo');
    photo.append(artImage(member.photo, 'art'));
  }
  const card = h(
    'button',
    // A label, not a title: the names wrap rather than cut off, so a tooltip only repeated them over the next card.
    { class: 'cast-member', 'data-focus-id': `cast-${member.id}`, 'aria-label': member.character ? t('titles.detail.cast-as', { name: member.name, character: member.character }) : member.name },
    photo,
    h('span', { class: 'cast-name' }, member.name),
    member.character ? h('span', { class: 'cast-character' }, member.character) : '',
  );
  card.addEventListener('click', onOpen);
  return card;
}

/** Someone from the crew (the addon's names only): initials, name and their role. */
export function crewMember(name: string, role: string): HTMLElement {
  const member = castMember(name);
  member.append(h('span', { class: 'cast-character' }, role));
  return member;
}

/** A cast member without a photo: their initials on a tinted circle. */
export function castMember(name: string): HTMLElement {
  // First and last name, so "Derek de Lint" is "DL", not "Dd".
  const words = name.split(/\s+/);
  const initials = [words[0], words.length > 1 ? words.at(-1) : undefined].map((word) => word?.[0]?.toLocaleUpperCase(locale()) ?? '').join('');
  return h('div', { class: 'cast-member' }, withHue(h('span', { class: 'cast-photo', 'aria-hidden': 'true' }, initials), fallbackHue(name)), h('span', { class: 'cast-name' }, name));
}
