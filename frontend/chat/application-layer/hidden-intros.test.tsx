import fs from 'fs';
import path from 'path';
import { describe, expect, it } from '@jest/globals';
import { findHiddenWord, plainText } from './hidden-intros';

type Case = { message: string, words: string[], found: string | null };

const casesByRule: Record<string, Case[]> = JSON.parse(fs.readFileSync(
  path.join(
    __dirname,
    '../../../backend/service/api/chat/hiddenwords/cases.json',
  ),
  'utf8',
));

describe('findHiddenWord', () => {
  it.each(Object.entries(casesByRule))('%s', (_rule, cases) => {
    const found = cases.map(({ message, words }) =>
      ({ message, words, found: findHiddenWord(message, words.map(plainText)) }));

    expect(found).toEqual(cases);
  });
});
