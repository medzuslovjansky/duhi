import { stem as be } from '@interslavic/stemmer/be';
import { stem as bg } from '@interslavic/stemmer/bg';
import { stem as cs } from '@interslavic/stemmer/cs';
import { stem as mk } from '@interslavic/stemmer/mk';
import { stem as pl } from '@interslavic/stemmer/pl';
import { stem as ru } from '@interslavic/stemmer/ru';
import { stem as sh } from '@interslavic/stemmer/sh';
import { stem as sk } from '@interslavic/stemmer/sk';
import { stem as sl } from '@interslavic/stemmer/sl';
import { stem as uk } from '@interslavic/stemmer/uk';
import { bare, type Lang } from './lang.ts';

/** The stemmer of each living language; Croatian and Serbian share the Serbo-Croatian one. */
const STEMMERS: Partial<Record<Lang, (word: string) => string>> = { ru, be, uk, pl, cs, sk, sl, hr: sh, sr: sh, mk, bg };
export const STEMMED = Object.keys(STEMMERS) as Lang[];

/** A title or a query as its words' stems (`Чешской Республике` gives `чешск республик`); nothing in other languages. */
export function stemKey(text: string, lang: Lang): string | undefined {
  const stem = STEMMERS[lang];
  const words = bare(text).match(/[\p{L}\p{M}]+/gu);
  if (!stem || !words) return undefined;
  const key = words.map(stem).join(' ');
  return key.replace(/ /g, '').length >= 2 ? key : undefined;
}
