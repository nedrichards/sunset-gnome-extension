# Sunset Appearance

Switch GNOME to dark mode at dusk and back to light at dawn. The times follow the seasons, wherever you are.

![Sunset Appearance preferences showing a temporary dark appearance and today’s dawn and dusk in London](docs/dark.png)

## Install

Download the [latest extension ZIP](https://github.com/nedrichards/sunset-gnome-extension/releases/latest/download/sunset-appearance%40nedrichards.com.shell-extension.zip) for GNOME Shell 45–51. In the folder where you saved it, run

```sh
gnome-extensions install --force sunset-appearance@nedrichards.com.shell-extension.zip
```

Log out and back in, then turn on **Sunset Appearance** in Extensions.

## Make it yours

Open **Location** in the extension’s preferences to choose a city or enter coordinates. Leave it on **Automatic** to use GNOME Location Services or Night Light’s saved location. Until it has a location, Sunset Appearance leaves your desktop alone.

Want a change? Pick **Light** or **Dark** here or use Quick Settings. Your choice lasts until the next dawn or dusk. Choose **Schedule** to switch back sooner.

[How it works](docs/how-it-works.md) · [Development](docs/maintenance.md) · [Release notes](CHANGELOG.md)
