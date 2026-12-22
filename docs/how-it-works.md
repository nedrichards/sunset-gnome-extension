# How Sunset Appearance works

## Civil twilight

There’s still plenty of daylight at sunset. Sunset Appearance waits until civil dusk, when the centre of the sun is 6° below the horizon. In the morning, civil dawn arrives at the same angle, a little before sunrise. Waiting for nautical or astronomical twilight would put the evening change much later in summer at higher latitudes.

The extension sets GNOME’s `org.gnome.desktop.interface color-scheme` to `prefer-dark` at civil dusk and `default` at civil dawn. Apps decide whether to follow that preference. Themes, wallpaper and Night Light are left alone. The switch uses GNOME Shell’s Dark Style animation when available.

The schedule follows the next crossing in time, even if dusk falls after midnight or only one crossing occurs that day. During polar day or night the extension checks again at midnight. All times use the computer’s time zone and clock format.

## Choosing a location

**Automatic** uses the desktop location portal and Night Light’s saved coordinates. With automatic switching and Location Services enabled, the extension requests a city-level location at most once a day. It closes its private portal connection after one result or ten seconds. No tracking session stays open.

Night Light’s saved coordinates can provide an immediate schedule even with Location Services off. The location picker shows the source, coordinates and age when known. Night Light and older caches have no reliable timestamp. Reading the cache never changes its age. A nearby city name is just a label. The calculation uses the saved coordinates.

**A fixed location** stops location requests. Search GNOME’s offline city list or enter latitude and longitude in decimal degrees, for example `51.5, -0.12`. City search favours exact names, then uses the desktop time zone and locale to distinguish places with the same name. The last manual choice and automatic fix are stored separately on this device. Choose **Automatic** to use the automatic fix again.

## Taking control

A change in Quick Settings or a temporary choice in Preferences lasts until the next civil dawn or dusk. Changing the location recalculates that deadline. **Schedule** resumes automatic switching immediately. Sleep and locking the screen preserve the choice. On wake or unlock, the extension checks whether a change is due. A midnight check during polar day or night keeps the choice until a real crossing.

Turning off **Automatic switching** leaves the current appearance in place, clears temporary choices and stops background timers, location requests and resume monitoring. It keeps the saved locations.

Disabling the extension in Extensions restores the previous appearance only if the extension still controls the current choice. A manual choice takes precedence.

For troubleshooting, turn on **Advanced → Debug logging** in Preferences to write diagnostics to the GNOME Shell log.
