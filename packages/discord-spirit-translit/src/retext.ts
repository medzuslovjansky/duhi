import { unified } from 'unified';
import retextEnglish from 'retext-english';
import retextSyntaxUrls from 'retext-syntax-urls';
import retextStringify from 'retext-stringify';
import type { Node, Parent } from 'unist';
import type { Source } from 'nlcst';
import type { Script } from '@interslavic/discord-lib-prefs';
import { isInScriptOrBalanced, UNICODE_SCRIPT } from './detect-script.ts';
import { transliterate } from './transliterate.ts';

function isSourceNode(node: Node): node is Source {
  return node.type === 'SourceNode';
}

function isParent(node: Node): node is Parent {
  return Array.isArray((node as Parent).children);
}

function retextRemoveNonTextNodes() {
  function visit(node: Node) {
    if (isSourceNode(node)) {
      node.value = '';
    }

    if (isParent(node)) {
      node.children.forEach(visit);
    }
  }

  return (tree: Node) => visit(tree);
}

const purifier = unified()
  .use(retextEnglish) // Parse text into a syntax tree
  .use(retextSyntaxUrls) // Classify URLs as syntax to preserve them
  .use(retextRemoveNonTextNodes)
  .use(retextStringify); // Convert back to string

const urlFinder = unified()
  .use(retextEnglish) // Parse text into a syntax tree
  .use(retextSyntaxUrls); // Classify URLs as syntax to preserve them

/** Where the URLs are in the text, as [start, end) offsets. */
function urlRanges(node: Node, ranges: Array<[number, number]> = []): Array<[number, number]> {
  if (isSourceNode(node) && node.position) {
    ranges.push([node.position.start.offset!, node.position.end.offset!]);
  } else if (isParent(node)) {
    node.children.forEach((child) => urlRanges(child, ranges));
  }

  return ranges;
}

/**
 * Discord markup that is not words: mentions (<@1>, <@!1>, <@&1>, <#1>), custom emoji (<:kek:1>, <a:kek:1>),
 * timestamps (<t:1700000000:R>), command links (</translit:1>), and code, inline or in blocks.
 */
const MARKUP = /<(?:@[!&]?\d+|#\d+|a?:\w+:\d+|t:-?\d+(?::[tTdDfFR])?|\/[\p{L}\p{N}_ -]+:\d+)>|```[\s\S]*?```|`[^`\n]+`/gu;

/** What stays as it is, as sorted, non-overlapping [start, end) offsets: URLs and Discord markup. */
function keptRanges(text: string, tree: Node): Array<[number, number]> {
  const ranges = [...urlRanges(tree), ...[...text.matchAll(MARKUP)].map((m): [number, number] => [m.index, m.index + m[0].length])];
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of ranges) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

/**
 * Text in `target` script, with its URLs and Discord markup as they are.
 * Unless `always`, text already in the target or balanced between scripts (a post with its copy) comes back unchanged.
 */
export async function transliterateWithUrlPreservation(text: string, target: Script = 'latn', always = false): Promise<string> {
  if (!always && isInScriptOrBalanced(String(await purifier.process(text)), target)) {
    return text;
  }

  // Words in the target script stay as they are (the engine would respell "world" as "vorld");
  // the rest goes to the engine in runs, because punctuation needs its neighbours:
  // in Glagolitic, `;` after a word is the question mark. A run starts with a letter: the titlo of a
  // Glagolitic number (Ⰱ҃) is a Cyrillic mark, and must stay with its letter
  const own = new RegExp(`((?:[\\p{Script=${UNICODE_SCRIPT[target]}}&&\\p{L}]\\p{M}*)+)`, 'v');
  const convert = (part: string) =>
    part
      .split(own)
      .map((run, i) => (i % 2 ? run : transliterate(run, target)))
      .join('');

  const tree = await urlFinder.run(urlFinder.parse(text));
  let result = '';
  let from = 0;
  for (const [start, end] of keptRanges(text, tree)) {
    result += convert(text.slice(from, start)) + text.slice(start, end);
    from = end;
  }

  return result + convert(text.slice(from));
}
