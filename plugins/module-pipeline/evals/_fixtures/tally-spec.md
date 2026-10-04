# tally: implementation spec v1.0

A command-line word-frequency counter. This document is the only source of
truth: every rule and number comes from here, and anything it does not
mention is out of scope.

## 1. Overview

| Item | Value |
| --- | --- |
| Language | JavaScript, Node.js 22+, ES modules, no third-party dependencies |
| Entry point | `bin/tally.js`, run as `node bin/tally.js [options] <file>...` |
| Tests | `node --test`; all logic must be testable without touching the real file system |
| Build step | none |

## 2. Behavior

1. Read every file given on the command line as UTF-8. With no file argument,
   read standard input.
2. Split the text into words. A word is a maximal run of Unicode letters and
   digits; an apostrophe or hyphen between two letters stays inside the word
   (`don't`, `well-known`). Everything else separates words.
3. Lower-case every word with `toLocaleLowerCase('en')`.
4. Count how often each word occurs across all inputs together.
5. Sort by count, highest first; equal counts sort by word, ascending, by code
   point.
6. Print the first N rows, one per line, as `<count>\t<word>`.

## 3. Options

| Option | Default | Meaning |
| --- | --- | --- |
| `-n, --top <N>` | 10 | Rows to print. A whole number from 1 to 10000. |
| `--min-length <L>` | 1 | Ignore words shorter than L characters. A whole number from 1 to 100. |
| `--stopwords <file>` | none | A UTF-8 file with one word per line; these words are not counted. Blank lines and lines starting with `#` are skipped. |
| `--json` | off | Print one JSON array of `{"word": string, "count": number}` objects instead of tab-separated rows. |
| `-h, --help` | | Print usage to standard output and exit 0. |

An option given twice keeps the last value.

## 4. Errors

| Situation | Message on standard error | Exit code |
| --- | --- | --- |
| Unknown option | `tally: unknown option <option>` | 2 |
| Option value missing or out of range | `tally: invalid value for <option>` | 2 |
| A file cannot be read | `tally: cannot read <path>` | 1 |

Nothing is printed to standard output when an error occurs. The first error
stops the program.

## 5. Acceptance

- `printf 'b a a\n' | node bin/tally.js` prints `2\ta` then `1\tb`.
- `--top 1` on the same input prints only `2\ta`.
- `--json` on the same input prints `[{"word":"a","count":2},{"word":"b","count":1}]`.
- `--min-length 2` on `a bb bb` prints `2\tbb`.
- `--top 0` exits with code 2 and prints `tally: invalid value for --top`.
- A stopwords file containing `a` removes `a` from every result above.
