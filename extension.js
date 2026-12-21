import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as LoginManager from 'resource:///org/gnome/shell/misc/loginManager.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {runScreenTransition} from './lib/screen-transition.js';
import {SunsetAppearanceController} from './shell/controller.js';

export default class SunsetAppearanceExtension extends Extension {
    enable() {
        this._controller = new SunsetAppearanceController(this.getSettings(), {
            loginManager: LoginManager.getLoginManager,
            animate: () => runScreenTransition(Main),
            baseline: this._baseline,
            lastApplied: this._lastApplied,
        });
    }

    disable() {
        // Shell also cycles extensions on lock and when reordering extensions.
        // Carry only the two scheme strings across those temporary stops.
        const uuid = this.metadata.uuid;
        const temporary = global.settings.get_strv('enabled-extensions').includes(uuid) &&
            !global.settings.get_strv('disabled-extensions').includes(uuid) &&
            !global.settings.get_boolean('disable-user-extensions');
        const {baseline, lastApplied} = this._controller.destroy({temporary});
        this._baseline = temporary ? baseline : null;
        this._lastApplied = temporary ? lastApplied : null;
        this._controller = null;
    }
}
