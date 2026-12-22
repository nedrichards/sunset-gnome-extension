# Development and maintenance

## Build and test

Use Node.js 24, Python 3.14, GJS, the GNOME desktop schemas, GLib tools, zip and unzip. GNOME’s offline city search uses the GWeather 4 typelib.

```sh
npm ci
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-shexli.txt
npm run check
```

The full check runs ESLint, Node and GJS tests, strict schema compilation, packaging, archive inspection and shexli. For focused checks use the following commands.

| Command | Coverage |
| --- | --- |
| `npm test` | Solar calculations, city search, location caching, appearance policy and transitions |
| `npm run test:gjs` | Controller and portal lifecycles with in-memory settings, a simulated clock and a fake location service |
| `npm run package` | Build `build/sunset-appearance@nedrichards.com.shell-extension.zip` |
| `npm run check:shexli` | Inspect the built ZIP and save `build/shexli.json` |

London is a reference case for both twilight and city search. The solar tests cover the IANA time zones exposed by Node, daylight saving boundaries, unusual offsets, the date line, polar conditions and civil dusk after midnight in Lerwick and Reykjavík.

## Run from a checkout

Compile the schema with `glib-compile-schemas --strict schemas`. For a source install, copy the extension files into the per-user extension directory. This replaces the files in that directory.

```sh
UUID=sunset-appearance@nedrichards.com
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"
mkdir -p "$DEST"
rsync -a --delete metadata.json extension.js prefs.js COPYING lib shell schemas "$DEST/"
glib-compile-schemas --strict "$DEST/schemas"
```

Log out and back in, then run `gnome-extensions enable "$UUID"` if needed. For a ZIP install, GNOME Shell 45 and later compile the schema during installation. The archive ships only the XML source.

## Automated checks

See [continuous integration](CI.md) for the runner matrix and artifact checks.

Dependabot proposes npm, Python, and GitHub Actions updates weekly. The Check workflow runs lint, unit tests, package checks, and shexli static analysis on changes and on demand. The ZIP is uploaded only after these checks pass. Tested extension ZIPs are named by checkout SHA and retained for 14 days, with download links in the Actions summary. GNOME Shell compatibility still needs validation in a real session before publishing an extension update.

The analyzer is the official [shexli from extensions-web](https://gitlab.gnome.org/Infrastructure/extensions-web/-/tree/master/shexli), installed from the published `shexli==0.2.1` package. `requirements-shexli.txt` pins the analyzer and both parser dependencies. A fresh install with tree-sitter 0.26.0 and tree-sitter-javascript 0.25.0 segfaults on our ZIP; tree-sitter 0.25.2 works. Review these pins together when updating the analyzer.

`scripts/check-shexli.py` checks the structured analysis result because the upstream CLI returns success even when it reports errors. Every finding, including warnings, fails the gate except one exact diagnostic: shexli 0.2.1's `EGO-M-004` rejects our `['45', '46', '47', '48', '49', '50', '51']` declaration because its metadata rule hardcodes 50 as the maximum version. This remains present in upstream commit `e053667b046ba8a9dbfd74503fdd0f5dc90939c5`. The exception matches the rule, severity, message, and complete metadata evidence; other invalid version declarations still fail. Remove it and update the corresponding test once upstream supports GNOME 51. Do not remove GNOME 51 from the shipped metadata to satisfy this outdated limit.

The unfiltered JSON report, including that exception, is retained as a separate `shexli-<SHA>` Actions artifact for 14 days, including when analysis finds a blocking issue. A crash or missing analyzer also fails the job. After packaging, `npm run test:shexli` exercises the gate with real scans of clean, warning-producing, and invalid ZIPs. Use the Python environment above for these commands.

GitHub repository settings also enable dependency vulnerability alerts, Dependabot security updates, and weekly CodeQL default setup. Security updates propose pull requests; they do not merge them or publish app releases. The default CodeQL configuration lives in GitHub settings, alongside these versioned maintenance workflows.
