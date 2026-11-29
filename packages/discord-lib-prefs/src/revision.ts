const COMMITS = 'https://github.com/medzuslovjansky/duhi/commit/';

/**
 * The bot's profile text ("About Me") with its line about the running commit replaced.
 * Each bot writes it on start; the deploy workflow waits until it shows the deployed commit.
 */
export function withRevision(description: string, sha: string): string {
  const rest = description
    .split('\n')
    .filter((line) => !line.includes(COMMITS))
    .join('\n')
    .trimEnd();

  return `${rest}\n\nVersija: ${COMMITS}${sha}`.trimStart();
}

/** The running build: commit, its time (Unix seconds) and the CI run, from the image's environment. */
export function revisionEmbed(sha?: string, commitTime?: string, runUrl?: string) {
  return {
    fields: [
      { name: 'Versija', value: sha ? `[${sha.slice(0, 7)}](${COMMITS}${sha})` : 'lokalna', inline: true },
      ...(commitTime ? [{ name: 'Data', value: `<t:${commitTime}:f> (<t:${commitTime}:R>)`, inline: true }] : []),
      ...(runUrl ? [{ name: 'Sostavjenje', value: `[GitHub Actions](${runUrl})`, inline: true }] : []),
    ],
  };
}
