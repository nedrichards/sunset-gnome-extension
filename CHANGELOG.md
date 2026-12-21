# Changelog

## Unreleased

- Keep manual appearance choices through lock and sleep until the next civil dawn or dusk.
- Handle civil twilight after midnight and days with a single crossing.
- Stop background work when automation is off and limit location requests to once a day.
- Use a private desktop portal session and show the source and known age of saved locations.
- Keep appearance switching functional without Shell animations and refresh Status only while visible.
- Exercise controller and location lifecycles in GJS on both CI architectures.

- Strengthen hosted workflow security, native architecture coverage, diagnostics and reviewed release provenance.

## 1.0.0 — 2026-10-17

First packaged GitHub release of Sunset Appearance, for GNOME Shell 45–51.

- Switch GNOME's native appearance preference at civil dusk and dawn.
- Request a coarse GeoClue location fix, with Night Light coordinates as a fallback.
- Respect manual appearance changes and offer a temporary light or dark override.
- Show the current schedule and cached location in preferences.
- Restore the previous appearance on disable when no later manual change overrides it.
- Use Shell's appearance transition, including the API location used by Shell 51.
- Gate release packages on ESLint, solar and policy tests, strict schema validation,
  archive inspection, and shexli static analysis.
- Ship schema XML without compiled schemas; GNOME Shell compiles it on installation.

The shexli gate preserves its full report and permits only the documented false
positive concerning the GNOME 51 version declaration. Static checks do not replace
real-session compatibility testing on each supported Shell version.
