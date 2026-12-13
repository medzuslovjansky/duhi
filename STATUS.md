# Status

Checked 2026-12-13 02:54 UTC by [this run](https://github.com/medzuslovjansky/duhi/actions/runs/49058726143). Updated every hour.

| Bot | Now | Running since (UTC) | Uptime, 30 days | Restarts, 24 h | Errors, 24 h |
| --- | --- | --- | --- | --- | --- |
| translit | 🟩 up | 2026-12-12 22:58 | 100.0% | 0 | 0 |
| slovo | 🟩 up | 2026-12-12 22:58 | 96.2% | 0 | 357 |

```mermaid
xychart-beta
  title "translit: errors per hour, last 24 h (UTC)"
  x-axis ["03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23", "00", "01", "02"]
  y-axis "errors" 0 --> 5
  bar [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
```

```mermaid
xychart-beta
  title "slovo: errors per hour, last 24 h (UTC)"
  x-axis ["03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23", "00", "01", "02"]
  y-axis "errors" 0 --> 357
  bar [0, 0, 0, 0, 0, 0, 0, 0, 357, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
```

## What the numbers mean

- **Up**: the bot's container was running, and not between crash restarts, when the hourly check looked. A bot that runs but has lost its connection to Discord still counts as up.
- **No answer**: the server did not answer the check. Up to 2 such checks in a row are left out of the uptime; from 3 on, they count as down.
- **Uptime**: the share of hourly checks that found it up.
- **Restarts**: times Docker restarted the container after it crashed. Deploys are not counted.
- **Errors**: lines the bot wrote to its error log, without stack trace lines. Lines an old container wrote shortly before a deploy replaced it are not counted.

The raw data is [history.json](history.json); the script is [scripts/status.ts](https://github.com/medzuslovjansky/duhi/blob/main/scripts/status.ts).
