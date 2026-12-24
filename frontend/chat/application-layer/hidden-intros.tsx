import * as _ from 'lodash';
import type { Conversation } from './index';

type HidingSettings = {
  hideRudeIntros: boolean
  hiddenWords: string[]
};

const defaultHidingSettings: HidingSettings = {
  hideRudeIntros: true,
  hiddenWords: [],
};

const plainText = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/’/g, '\'')
    .replace(/\s+/g, ' ')
    .trim();

const spaceOutWords = _.memoize((text: string): string =>
  ` ${plainText(text)} `
    .replace(/[^\p{L}\p{M}\p{N} ]|\p{Lo}\p{M}*/gu, ' $& ')
    .replace(/ {2,}/g, ' '));

const makeHiddenWordFinder = _.memoize((hiddenWords: string[]) => {
  const needles = hiddenWords.map(spaceOutWords);

  return _.memoize((message: string): string | null => {
    const haystack = spaceOutWords(message);

    return hiddenWords[
      needles.findIndex((needle) => haystack.includes(needle))] ?? null;
  });
});

makeHiddenWordFinder.cache = new WeakMap();

const findHiddenWord = (
  message: string,
  hiddenWords: string[],
): string | null =>
  hiddenWords.length > 0
    ? makeHiddenWordFinder(hiddenWords)(message)
    : null;

const isHiddenAsRude = (
  conversation: Conversation,
  { hideRudeIntros }: HidingSettings,
): boolean =>
  conversation.isRude && hideRudeIntros;

const isHiddenIntro = (
  conversation: Conversation,
  settings: HidingSettings,
): boolean =>
  isHiddenAsRude(conversation, settings) || (
    conversation.location === 'intros' &&
    findHiddenWord(conversation.lastMessage, settings.hiddenWords) !== null
  );

export {
  HidingSettings,
  defaultHidingSettings,
  findHiddenWord,
  isHiddenAsRude,
  isHiddenIntro,
  plainText,
};
