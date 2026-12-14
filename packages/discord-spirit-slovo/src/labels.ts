import { standard, type Lang, type Script } from './lang.ts';
import type { Lemma } from './search.types.ts';
import siteLabels from './site-labels.json' with { type: 'json' };

export type LabelKey = keyof typeof siteLabels | keyof typeof UNREVIEWED;

/**
 * A label in the reader's language: the dictionary site's (scripts/vendor-site-labels.ts), else the bot's
 * own below; in Interslavic when there is no reader or no translation, in the reader's script.
 */
export function label(key: LabelKey, lang?: Lang, script?: Script): string {
  const entry: Partial<Record<Lang, string>> = key in UNREVIEWED ? UNREVIEWED[key as keyof typeof UNREVIEWED] : siteLabels[key as keyof typeof siteLabels];
  const text = (lang && lang !== 'isv' && entry[lang]) || undefined;
  return text ?? standard(entry.isv!, script);
}

/**
 * Labels the dictionary site lacks: the bot's own wording, pending review (the Interslavic of the variant
 * footnotes is the owner's). Every language but Interslavic is a machine translation, to be checked by its speakers.
 */
export const UNREVIEWED = {
  /** Footnotes for the kinds of variant forms (Variant=Athematic, Short, Long), the owner's wording. */
  athematic: { isv: 'atematična forma', en: 'athematic form', ru: 'атематическая форма', be: 'атэматычная форма', uk: 'атематична форма', pl: 'forma atematyczna', cs: 'atematický tvar', sk: 'atematický tvar', sl: 'atematska oblika', hr: 'atematski oblik', sr: 'атематски облик', mk: 'атематска форма', bg: 'атематична форма' },
  long: { isv: 'dolga forma', en: 'long form', ru: 'длинная форма', be: 'доўгая форма', uk: 'довга форма', pl: 'forma długa', cs: 'dlouhý tvar', sk: 'dlhý tvar', sl: 'dolga oblika', hr: 'dugi oblik', sr: 'дуги облик', mk: 'долга форма', bg: 'дълга форма' },
  /** Footnote of an adjective's short form (dobr*); from kråtky + forma in the dictionary. */
  shortForm: { isv: 'kratka forma', en: 'short form', ru: 'краткая форма', be: 'кароткая форма', uk: 'коротка форма', pl: 'forma krótka', cs: 'krátký tvar', sk: 'krátky tvar', sl: 'kratka oblika', hr: 'kratki oblik', sr: 'кратки облик', mk: 'кратка форма', bg: 'кратка форма' },
  /** Button that posts an answer to the channel. */
  showAll: { isv: 'Pokaži vsim', en: 'Show everyone', ru: 'Показать всем', be: 'Паказаць усім', uk: 'Показати всім', pl: 'Pokaż wszystkim', cs: 'Ukázat všem', sk: 'Ukázať všetkým', sl: 'Pokaži vsem', hr: 'Pokaži svima', sr: 'Прикажи свима', mk: 'Покажи им на сите', bg: 'Покажи на всички' },
  remember: { isv: 'Pametaj moj izbor', en: 'Remember my choice', ru: 'Запомнить выбор', be: 'Запомніць выбар', uk: 'Запамʼятати вибір', pl: 'Zapamiętaj wybór', cs: 'Zapamatovat volbu', sk: 'Zapamätať voľbu', sl: 'Zapomni si izbiro', hr: 'Zapamti izbor', sr: 'Запамти избор', mk: 'Запомни го изборот', bg: 'Запомни избора' },
  /** Title of the card above the results, and above a shared word card; its rows: what was searched, where the answer comes from, who shared it. */
  results: { isv: 'Rezultaty gledanja', en: 'Search results', ru: 'Результаты поиска', be: 'Вынікі пошуку', uk: 'Результати пошуку', pl: 'Wyniki wyszukiwania', cs: 'Výsledky hledání', sk: 'Výsledky hľadania', sl: 'Rezultati iskanja', hr: 'Rezultati pretrage', sr: 'Резултати претраге', mk: 'Резултати од пребарувањето', bg: 'Резултати от търсенето' },
  wordCard: { isv: 'Karta slova', en: 'Word card', ru: 'Карточка слова', be: 'Картка слова', uk: 'Картка слова', pl: 'Karta słowa', cs: 'Karta slova', sk: 'Karta slova', sl: 'Kartica besede', hr: 'Kartica riječi', sr: 'Картица речи', mk: 'Картичка на зборот', bg: 'Карта на думата' },
  what: { isv: 'Čto', en: 'What', ru: 'Что', be: 'Што', uk: 'Що', pl: 'Co', cs: 'Co', sk: 'Čo', sl: 'Kaj', hr: 'Što', sr: 'Шта', mk: 'Што', bg: 'Какво' },
  /** The start of the answer to a lookup command asked for nothing; the command names follow it. */
  howToAsk: { isv: 'Kako koristati komandu', en: 'How to use the command', ru: 'Как пользоваться командой', be: 'Як карыстацца камандай', uk: 'Як користуватися командою', pl: 'Jak używać polecenia', cs: 'Jak používat příkaz', sk: 'Ako používať príkaz', sl: 'Kako uporabljati ukaz', hr: 'Kako koristiti naredbu', sr: 'Како користити наредбу', mk: 'Како да се користи командата', bg: 'Как да използвате командата' },
  synonym: { isv: 'sinonim', en: 'synonym', ru: 'синоним', be: 'сінонім', uk: 'синонім', pl: 'synonim', cs: 'synonymum', sk: 'synonymum', sl: 'sinonim', hr: 'sinonim', sr: 'синоним', mk: 'синоним', bg: 'синоним' },
  entryId: { isv: 'ID v slovniku', en: 'Dictionary entry number', ru: 'Номер статьи словаря', be: 'Нумар артыкула слоўніка', uk: 'Номер статті словника', pl: 'Numer hasła słownika', cs: 'Číslo hesla slovníku', sk: 'Číslo hesla slovníka', sl: 'Številka gesla v slovarju', hr: 'Broj natuknice rječnika', sr: 'Број одреднице речника', mk: 'Број на одредницата во речникот', bg: 'Номер на статията в речника' },
  where: { isv: 'Kde', en: 'Where', ru: 'Где', be: 'Дзе', uk: 'Де', pl: 'Gdzie', cs: 'Kde', sk: 'Kde', sl: 'Kje', hr: 'Gdje', sr: 'Где', mk: 'Каде', bg: 'Къде' },
  who: { isv: 'Kto', en: 'Who', ru: 'Кто', be: 'Хто', uk: 'Хто', pl: 'Kto', cs: 'Kdo', sk: 'Kto', sl: 'Kdo', hr: 'Tko', sr: 'Ко', mk: 'Кој', bg: 'Кой' },
  /** Nothing found: where it was searched, how long it took, among how many entries of each source. */
  everywhere: { isv: 'Vsekde', en: 'Everywhere', ru: 'Везде', be: 'Усюды', uk: 'Скрізь', pl: 'Wszędzie', cs: 'Všude', sk: 'Všade', sl: 'Povsod', hr: 'Svugdje', sr: 'Свуда', mk: 'Насекаде', bg: 'Навсякъде' },
  took: { isv: 'Čas', en: 'Time', ru: 'Время', be: 'Час', uk: 'Час', pl: 'Czas', cs: 'Čas', sk: 'Čas', sl: 'Čas', hr: 'Vrijeme', sr: 'Време', mk: 'Време', bg: 'Време' },
  /** Milliseconds, after how long a search that found nothing took. */
  ms: { isv: 'ms', en: 'ms', ru: 'мс', be: 'мс', uk: 'мс', pl: 'ms', cs: 'ms', sk: 'ms', sl: 'ms', hr: 'ms', sr: 'мс', mk: 'мс', bg: 'мс' },
  entries: { isv: 'Člankov', en: 'Entries', ru: 'Статей', be: 'Артыкулаў', uk: 'Статей', pl: 'Haseł', cs: 'Hesel', sk: 'Hesiel', sl: 'Gesel', hr: 'Natuknica', sr: 'Одредница', mk: 'Одредници', bg: 'Статии' },
  /** The where option of /gledaj and /lookup: the dictionary only (with everywhere and wikipedia). */
  dictionary: { isv: 'Slovnik', en: 'Dictionary', ru: 'Словарь', be: 'Слоўнік', uk: 'Словник', pl: 'Słownik', cs: 'Slovník', sk: 'Slovník', sl: 'Slovar', hr: 'Rječnik', sr: 'Речник', mk: 'Речник', bg: 'Речник' },
  /** Button to the article of the Interslavic Wikipedia: Wikipedia's own name in each language. */
  wikipedia: { isv: 'Vikipedija', en: 'Wikipedia', ru: 'Википедия', be: 'Вікіпедыя', uk: 'Вікіпедія', pl: 'Wikipedia', cs: 'Wikipedie', sk: 'Wikipédia', sl: 'Wikipedija', hr: 'Wikipedija', sr: 'Википедија', mk: 'Википедија', bg: 'Уикипедия' },
  /** A name Wikipedia redirects to the article. */
  redirect: { isv: 'redirekt', en: 'redirect', ru: 'перенаправление', be: 'перанакіраванне', uk: 'перенаправлення', pl: 'przekierowanie', cs: 'přesměrování', sk: 'presmerovanie', sl: 'preusmeritev', hr: 'preusmjeravanje', sr: 'преусмерење', mk: 'пренасочување', bg: 'пренасочване' },
  /** What the bot does, at the top of the /duh-slova panel. */
  about: {
    isv: '`/gledaj`, `/lookup` — slovo v medžuslovjanskom slovniku, iz medžuslovjanskogo ili iz drugogo jezyka.\nVsaka karta od bota imaje svoju opciju izbora jezyka i pisma; izbor parametrov tut vlivaje jedino na nove odgovory.',
    en: '`/gledaj`, `/lookup` — a word in the Interslavic dictionary, from Interslavic or from another language.\nEvery card from the bot has its own choice of language and script; the settings here affect only new answers.',
    ru: '`/gledaj`, `/lookup` — слово в междуславянском словаре, с междуславянского или с другого языка.\nУ каждой карточки бота есть свой выбор языка и алфавита; настройки здесь влияют только на новые ответы.',
    be: '`/gledaj`, `/lookup` — слова ў міжславянскім слоўніку, з міжславянскай або з іншай мовы.\nКожная картка бота мае свой выбар мовы і алфавіта; налады тут уплываюць толькі на новыя адказы.',
    uk: '`/gledaj`, `/lookup` — слово в міжслов\'янському словнику, з міжслов\'янської або з іншої мови.\nКожна картка бота має власний вибір мови й абетки; налаштування тут впливають лише на нові відповіді.',
    pl: '`/gledaj`, `/lookup` — słowo w słowniku międzysłowiańskim, z języka międzysłowiańskiego lub z innego.\nKażda karta bota ma własny wybór języka i alfabetu; ustawienia tutaj wpływają tylko na nowe odpowiedzi.',
    cs: '`/gledaj`, `/lookup` — slovo v mezislovanském slovníku, z mezislovanštiny nebo z jiného jazyka.\nKaždá karta od bota má vlastní volbu jazyka a písma; nastavení zde ovlivňuje jen nové odpovědi.',
    sk: '`/gledaj`, `/lookup` — slovo v medzislovanskom slovníku, z medzislovančiny alebo z iného jazyka.\nKaždá karta od bota má vlastnú voľbu jazyka a písma; nastavenia tu ovplyvňujú len nové odpovede.',
    sl: '`/gledaj`, `/lookup` — beseda v medslovanskem slovarju, iz medslovanščine ali iz drugega jezika.\nVsaka kartica bota ima svojo izbiro jezika in pisave; nastavitve tukaj vplivajo le na nove odgovore.',
    hr: '`/gledaj`, `/lookup` — riječ u međuslavenskom rječniku, s međuslavenskog ili s drugog jezika.\nSvaka kartica bota ima vlastiti izbor jezika i pisma; postavke ovdje utječu samo na nove odgovore.',
    sr: '`/gledaj`, `/lookup` — реч у међусловенском речнику, са међусловенског или са другог језика.\nСвака картица бота има сопствени избор језика и писма; подешавања овде утичу само на нове одговоре.',
    mk: '`/gledaj`, `/lookup` — збор во меѓусловенскиот речник, од меѓусловенски или од друг јазик.\nСекоја картичка од ботот има свој избор на јазик и писмо; поставките тука влијаат само на новите одговори.',
    bg: '`/gledaj`, `/lookup` — дума в междуславянския речник, от междуславянски или от друг език.\nВсяка карта от бота има свой избор на език и азбука; настройките тук засягат само новите отговори.',
  },
  /** Description of /duh-slova. */
  settingsCommand: { isv: 'Parametry i versija Duha Slova', en: 'Settings and version of Duh Slova', ru: 'Настройки и версия Duh Slova', be: 'Налады і версія Duh Slova', uk: 'Налаштування і версія Duh Slova', pl: 'Ustawienia i wersja Duh Slova', cs: 'Nastavení a verze Duh Slova', sk: 'Nastavenia a verzia Duh Slova', sl: 'Nastavitve in različica Duh Slova', hr: 'Postavke i verzija Duh Slova', sr: 'Подешавања и верзија Duh Slova', mk: 'Поставки и верзија на Duh Slova', bg: 'Настройки и версия на Duh Slova' },
} as const;

/** Names, neither translated nor transliterated: the sources an answer comes from. */
export const NAMES = {
  inDictionary: 'Dictionary',
  inWikipedia: 'Wikipedia',
  dictionary: 'Interslavic Dictionary',
  titles: 'Wiki Titles',
  redirects: 'Wiki Redirects',
} as const;

const POS: Record<string, LabelKey> = {
  NOUN: 'noun',
  PROPN: 'noun',
  VERB: 'verb',
  AUX: 'verb',
  ADJ: 'adjective',
  ADV: 'adverb',
  PRON: 'pronoun',
  NUM: 'numeral',
  ADP: 'preposition',
  CCONJ: 'conjunction',
  SCONJ: 'conjunction',
  PART: 'particle',
  INTJ: 'interjection',
};

/** 'imennik, žensky rod' from the lemma's tags, the way the dictionary site composes it. */
export function partOfSpeech(lemma: Pick<Lemma, 'upos' | 'xpos'>, lang?: Lang, script?: Script): string {
  const { xpos } = lemma;
  if (xpos === 'phrase' || !lemma.upos) return label('phrase', lang, script);
  if (/^prefix/.test(xpos)) return label('prefix', lang, script);
  if (/^suffix/.test(xpos)) return label('suffix', lang, script);

  const head = POS[lemma.upos];
  if (!head) return xpos;
  const parts: string[] = [label(head, lang, script)];

  if (head === 'noun') {
    if (/^m\.\s*\/\s*f\./.test(xpos)) parts.push(label('noun-masculineOrFeminine', lang, script));
    else if (/^m\./.test(xpos)) parts.push(label('noun-masculine', lang, script));
    else if (/^f\./.test(xpos)) parts.push(label('noun-feminine', lang, script));
    else if (/^n\./.test(xpos)) parts.push(label('noun-neuter', lang, script));
    if (/\banim\./.test(xpos)) parts.push(label('masculineAnimate', lang, script));
    if (/\bpl\./.test(xpos)) parts.push(label('noun-plural', lang, script));
    if (/\bsg\./.test(xpos)) parts.push(label('noun-singular', lang, script));
  }
  if (head === 'verb') {
    if (/\bipf\.\s*\/\s*pf\./.test(xpos)) parts.push(label('verb-imperfectiveOrPerfective', lang, script));
    else if (/\bipf\./.test(xpos)) parts.push(label('verb-imperfective', lang, script));
    else if (/\bpf\./.test(xpos)) parts.push(label('verb-perfective', lang, script));
  }
  return parts.join(', ');
}
