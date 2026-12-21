# Sunset Appearance

A GNOME Shell extension for GNOME Shell 45 to 51 that switches GNOME's native appearance preference at civil twilight.

At civil dusk it sets:

```text
org.gnome.desktop.interface color-scheme = 'prefer-dark'
```

At civil dawn it sets:

```text
org.gnome.desktop.interface color-scheme = 'default'
```

Sunset Appearance uses a city-level location from the desktop location portal or GNOME Night Light’s saved coordinates. It keeps the last usable location locally. With no location, it leaves your appearance alone.

Manual changes are respected. If the appearance setting is changed away from the value the extension last applied, the extension waits until the next scheduled dawn or dusk transition before changing it again. Preferences also offers an explicit temporary light or dark choice, which is cleared at that next transition.

## Why Civil Twilight?

Sunset is not a single instant for practical use. After the sun drops below the horizon, the sky passes through recognised twilight stages based on how far the centre of the sun is below the horizon:

- **Civil twilight**: from sunset until the sun is 6 degrees below the horizon, and from 6 degrees below the horizon until sunrise in the morning. There is usually still enough natural light for normal outdoor activity.
- **Nautical twilight**: from 6 to 12 degrees below the horizon. The horizon becomes difficult to distinguish, but there is still visible light in the sky.
- **Astronomical twilight**: from 12 to 18 degrees below the horizon. After this, the sky is as dark as it is going to get for astronomical observation.

This extension uses civil dusk and civil dawn because the goal is not to model full darkness. It is to switch GNOME's appearance when the environment starts to feel like evening, and to switch back when daylight has returned enough for a light interface to make sense. Civil twilight is the earliest of the standard twilight thresholds, so it matches that human-facing transition better than nautical or astronomical twilight.

Using civil twilight also avoids making dark mode arrive very late in summer at higher latitudes. Waiting for nautical or astronomical dusk can be noticeably delayed, or may not happen at all in some places and seasons. Civil twilight gives a more predictable appearance change while still being based on the user's real location and date.

## Product Decisions

The extension is deliberately small. It does one thing: it changes GNOME's existing colour-scheme preference at a natural point in the day. It does not try to replace Night Light, apply custom themes, control wallpaper, or manage application-specific dark modes.

### Use GNOME's Native Appearance Setting

The extension writes to:

```text
org.gnome.desktop.interface color-scheme
```

That means it uses the same platform preference exposed by GNOME Settings. Applications that follow GNOME's colour-scheme setting respond normally, and applications that ignore it are left alone. This keeps the extension predictable and avoids maintaining a separate theme system.

The extension uses the same animation as GNOME Shell’s Dark Style toggle when available. If the animation is unavailable, the preference still changes.

### Switch at Civil Dusk and Civil Dawn

The appearance changes are based on civil twilight rather than clock time, sunrise, sunset, or full darkness:

- Civil dusk sets the scheme to `prefer-dark`.
- Civil dawn sets the scheme back to `default`.

This makes the switch follow the user's actual place and season. A fixed time would be wrong for much of the year, especially at higher latitudes. Sunset alone is usually too early, because there can still be plenty of useful daylight. Nautical or astronomical twilight are usually too late for an interface preference, because they describe much darker conditions than the point where a desktop starts to feel like it belongs in evening mode.

### Location and battery use

With automatic switching and system Location Services enabled, the extension asks the desktop location portal for a city-level fix at most once a day. The request ends after one result or ten seconds. The extension closes its own connection and keeps no tracking session open.

Night Light’s saved coordinates can provide an immediate schedule, even with Location Services switched off. Night Light supplies no fix time, so Status shows an unknown age for these coordinates and for older caches. Reading a saved value never makes it newer.

Switching automation off leaves your current appearance in place, clears temporary choices and stops location requests, timers and resume monitoring. The local cache remains available for the next time you turn it on.

### Manual changes

A change in Quick Settings or a temporary choice in Preferences lasts until the next civil dawn or dusk. Choose Scheduled to resume the schedule early. The extension checks the deadline after sleep and unlock. In polar conditions it rechecks at midnight while keeping the override until a real crossing.

### Status

The Status page shows the current appearance, solar period, next switch, temporary choice and cached coordinates. The page updates while visible.

### Disabling the extension

Locking and unlocking the screen leaves the appearance in place unless a switch is due. When you explicitly disable the extension it restores the previous appearance only if it still owns the current choice. A manual choice takes precedence.

## Development

Compile the schema while running from a checkout:

```sh
glib-compile-schemas schemas
```

Run the automated tests:

```sh
npm test
```

The test suite keeps London as an explicit reference case, then stress-tests the solar scheduling code across every IANA timezone exposed by the local Node/tzdata build. It also includes real-world Antarctic and Arctic locations, date-line longitudes, polar and tropical latitudes, DST boundaries, awkward offset zones such as Lord Howe, Chatham, Marquesas, Newfoundland, Casablanca, Gaza, Tehran, Santiago, and Apia, and regression cases for civil dusk after midnight in Lerwick and Reykjavík.

Run the controller and portal tests with GJS and the GNOME desktop schemas installed. These tests use in-memory settings, a simulated clock and a fake location service.

```sh
npm run test:gjs
```

The complete review check includes both suites, ESLint, strict schema compilation, packaging, archive inspection and shexli static analysis (Python 3.14).

```sh
npm ci
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-shexli.txt
npm run check
```

Build an installable extension zip:

```sh
npm run package
```

The zip is written to `build/sunset-appearance@nedrichards.com.shell-extension.zip`.

GNOME Shell 45+ compiles the schema during installation, so the ZIP contains only its XML source. To analyze an already built ZIP, run `npm run check:shexli` with the Python environment active. The full report is saved to `build/shexli.json`. Warnings and errors block the check, apart from the exact, documented GNOME 51 false positive described in [Maintenance](docs/maintenance.md).

## Local Install

For a source install:

```sh
UUID=sunset-appearance@nedrichards.com
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"
mkdir -p "$DEST"
rsync -a --delete metadata.json extension.js prefs.js COPYING lib shell schemas "$DEST/"
glib-compile-schemas "$DEST/schemas"
gnome-extensions enable "$UUID"
```

Restart GNOME Shell or log out and back in if the extension is not visible immediately.

See [Maintenance](docs/maintenance.md) for dependency and CI package checks.

For hosted checks and artifacts, see [continuous integration](docs/CI.md).
