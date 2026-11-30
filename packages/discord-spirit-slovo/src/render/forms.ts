import type { Token } from '@interslavic/conllu';
import { label, type LabelKey } from '../labels.ts';
import type { Script } from '@interslavic/discord-lib-prefs';
import { inScript, standard, type Lang } from '../lang.ts';

/** A table of forms; the first cell of a row names it. */
export interface FormTable {
  title: string;
  header: string[];
  rows: string[][];
}

type Feats = Record<string, string | undefined>;
type Column = { key: LabelKey; when: Feats };

const CASES: [string, LabelKey][] = [
  ['Nom', 'caseNom'],
  ['Acc', 'caseAcc'],
  ['Gen', 'caseGen'],
  ['Loc', 'caseLoc'],
  ['Dat', 'caseDat'],
  ['Ins', 'caseIns'],
  ['Voc', 'caseVoc'],
];

/**
 * Cases in the order a reader's school grammar lists them, so that the Czech `1.pád`…`7.pád` come
 * in their numbers. Interslavic and English keep the dictionary's order, which pairs the cases that
 * often share a form (Nom/Acc, Gen/Loc).
 */
const EAST_POLISH = ['Nom', 'Gen', 'Dat', 'Acc', 'Ins', 'Loc', 'Voc'];
const CZECH_SOUTH = ['Nom', 'Gen', 'Dat', 'Acc', 'Voc', 'Loc', 'Ins'];
const CASE_ORDER: Partial<Record<Lang, string[]>> = {
  ru: EAST_POLISH, be: EAST_POLISH, uk: EAST_POLISH, pl: EAST_POLISH, bg: EAST_POLISH, mk: EAST_POLISH,
  cs: CZECH_SOUTH, sk: CZECH_SOUTH, hr: CZECH_SOUTH, sr: CZECH_SOUTH,
  sl: ['Nom', 'Gen', 'Dat', 'Acc', 'Loc', 'Ins', 'Voc'],
};

function casesFor(lang?: Lang): [string, LabelKey][] {
  const order = lang && CASE_ORDER[lang];
  return order ? order.map((c) => CASES.find(([name]) => name === c)!) : CASES;
}

// Conjugation rows are named by personal pronouns (dictionary entries ja, ty, on, my, vy, oni).
const PERSONS: [string, string, string][] = [
  ['1', 'Sing', 'ja'],
  ['2', 'Sing', 'ty'],
  ['3', 'Sing', 'on'],
  ['1', 'Plur', 'my'],
  ['2', 'Plur', 'vy'],
  ['3', 'Plur', 'oni'],
];

const feats = (token: Token) => (token.feats ?? {}) as Feats;
// a plural-only noun (jętra) has Number=Ptan: its forms belong to the plural column
const number = (v: string | undefined) => (v === 'Ptan' ? 'Plur' : v);
const fits = (token: Token, when: Feats) =>
  Object.entries(when).every(([k, v]) => (k === 'Number' ? number(feats(token).Number) : feats(token)[k]) === v);

/** Kinds of variant forms (CoNLL-U `Variant`) and the footnote that explains each. */
const VARIANTS = {
  Athematic: 'athematic',
  Short: 'shortForm',
  Long: 'long',
} as const satisfies Record<string, LabelKey>;
type Variant = keyof typeof VARIANTS;
/** What a form is marked for: a variant, or the animate one of an animate/inanimate pair (dobrogo/dobry). */
export type Mark = Variant | 'Anim';

/** A mark's footnote in the reader's language; the animate one as the dictionary labels it. */
export const footnote = (mark: Mark, lang?: Lang, script?: Script) => label(mark === 'Anim' ? 'masculineAnimate' : VARIANTS[mark], lang, script);

/** Marks given out in reading order: the first kind met in a card gets *, the next **. */
export type Marks = Map<Mark, string>;
const markOf = (marks: Marks, mark: Mark) => {
  if (!marks.has(mark)) marks.set(mark, '*'.repeat(marks.size + 1));
  return marks.get(mark)!;
};

/**
 * Forms of one cell: plain forms first, then marked ones.
 * A long and a short form side by side (osuđaješ/osuđaš) are equal alternatives and stay unmarked.
 */
function cell(tokens: Token[], when: Feats, used: Marks, script?: Script): string {
  const forms: { form: string; mark?: Mark }[] = [];
  const fitting = tokens.filter((token) => fits(token, when));
  // an animate and an inanimate form in one cell: the animate one is marked
  const both = fitting.some((t) => feats(t).Animacy === 'Anim') && fitting.some((t) => feats(t).Animacy === 'Inan');
  for (const token of fitting) {
    const form = standard(token.form, script);
    const variant = feats(token).Variant;
    const mark = variant && variant in VARIANTS ? (variant as Variant) : both && feats(token).Animacy === 'Anim' ? 'Anim' : undefined;
    if (!forms.some((f) => f.form === form)) forms.push({ form, mark });
  }
  const pair = forms.some((f) => f.mark === 'Long') && forms.some((f) => f.mark === 'Short');
  const marked = (f: (typeof forms)[number]) => f.mark && !(pair && (f.mark === 'Long' || f.mark === 'Short'));
  const ordered = [...forms.filter((f) => !marked(f)), ...forms.filter(marked)];
  return (
    ordered
      .map((f) => (marked(f) ? f.form + markOf(used, f.mark!) : f.form))
      .join('/') || '—'
  );
}

/**
 * One narrow table per column (number, or gender for adjectives), rows by case.
 * Discord shows them side by side on a computer and one under another on a phone,
 * where a single wide table would wrap.
 */
function caseTables(tokens: Token[], columns: Column[], used: Marks, lang?: Lang, script?: Script): FormTable[] {
  const cases = casesFor(lang).filter(([c]) => tokens.some((t) => feats(t).Case === c));
  if (!cases.length) return []; // forms without a case (bratja) make no table
  return columns
    .filter((column) => tokens.some((t) => fits(t, column.when)))
    .map((column) => ({
      title: label(column.key, lang, script),
      header: [],
      rows: cases.map(([c, key]) => [label(key, lang, script), cell(tokens, { ...column.when, Case: c }, used, script)]),
    }));
}

/** Word-card tables: declension for nominal words, conjugation for verbs; forms in `script`, standard Latin by default. */
export function formTables(tokens: Token[], upos: string, lang?: Lang, used: Marks = new Map(), script?: Script): FormTable[] {
  if (tokens.length === 0) return [];

  if (upos === 'VERB' || upos === 'AUX') {
    const tables: FormTable[] = [];
    const infinitive = cell(tokens, { VerbForm: 'Inf' }, used, script);
    if (infinitive !== '—') tables.push({ title: label('infinitive', lang, script), header: [], rows: [[infinitive]] });
    const present = PERSONS.map(([Person, Number, who]) => [
      inScript(who, script),
      cell(tokens, { VerbForm: 'Fin', Mood: 'Ind', Tense: 'Pres', Person, Number }, used, script),
    ]);
    if (present.some(([, form]) => form !== '—')) tables.push({ title: label('present', lang, script), header: [], rows: present });
    const past = (
      [
        ['masculine', { Gender: 'Masc', Number: 'Sing' }],
        ['feminine', { Gender: 'Fem', Number: 'Sing' }],
        ['neuter', { Gender: 'Neut', Number: 'Sing' }],
        ['plural', { Number: 'Plur' }],
      ] as [LabelKey, Feats][]
    ).map(([key, when]) => [label(key, lang, script), cell(tokens, { VerbForm: 'Part', Tense: 'Past', Voice: 'Act', ...when }, used, script)]);
    if (past.some(([, form]) => form !== '—')) tables.push({ title: label('past', lang, script), header: [], rows: past });
    const imperative = PERSONS.filter(([p, n]) => (p === '2' && n === 'Sing') || (p !== '3' && n === 'Plur')).map(
      ([Person, Number, who]) => [inScript(who, script), cell(tokens, { Mood: 'Imp', Person, Number }, used, script)],
    );
    if (imperative.some(([, form]) => form !== '—'))
      tables.push({ title: label('imperative', lang, script), header: [], rows: imperative });
    return tables;
  }

  const byGender = tokens.some((t) => feats(t).Gender) && upos !== 'NOUN' && upos !== 'PROPN';
  const columns: Column[] = byGender
    ? [
        { key: 'masculine', when: { Number: 'Sing', Gender: 'Masc' } },
        { key: 'neuter', when: { Number: 'Sing', Gender: 'Neut' } },
        { key: 'feminine', when: { Number: 'Sing', Gender: 'Fem' } },
        { key: 'plural', when: { Number: 'Plur' } },
      ]
    : [
        { key: 'singular', when: { Number: 'Sing' } },
        { key: 'plural', when: { Number: 'Plur' } },
      ];
  // adjectives: the positive degree; the short form (dobr) in its cell, the nominative, with a footnote
  const positive = tokens.filter((t) => !feats(t).Degree || feats(t).Degree === 'Pos');
  return caseTables(positive, columns, used, lang, script);
}

/** Monospace text, columns padded to the widest cell. */
export function tableText(table: FormTable): string {
  const lines = table.header.length ? [table.header, ...table.rows] : table.rows;
  const widths = lines[0].map((_, i) => Math.max(...lines.map((line) => [...(line[i] ?? '')].length)));
  return lines.map((line) => line.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd()).join('\n');
}
