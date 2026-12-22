import Gtk from 'gi://Gtk';

// The three previews share a horizon so the sky is easy to compare.
// Draw at the allocated size, including on fractional-scale displays.
function drawSky(cr, width, height, choice) {
    const [sky, sun, ridge, hill] = {
        none: [0xf5a47c, 0xffe6a3, 0xad5878, 0x553965],
        light: [0x83cdf5, 0xfff3af, 0x53a6cc, 0x276998],
        dark: [0x252755, 0xebeaff, 0x444680, 0x171938],
    }[choice];
    function color(rgb) {
        cr.setSourceRGB((rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255);
    }
    function disc(x, y, radius, rgb) {
        color(rgb);
        cr.save();
        cr.translate(x, y);
        cr.scale(120 / width, 68 / height);
        cr.arc(0, 0, radius, 0, 2 * Math.PI);
        cr.restore();
        cr.fill();
    }

    cr.scale(width / 120, height / 68);
    cr.moveTo(8, 0);
    cr.arc(112, 8, 8, -Math.PI / 2, 0);
    cr.arc(112, 60, 8, 0, Math.PI / 2);
    cr.arc(8, 60, 8, Math.PI / 2, Math.PI);
    cr.arc(8, 8, 8, Math.PI, Math.PI * 1.5);
    cr.clip();
    color(sky);
    cr.paint();
    if (choice === 'dark') {
        for (const [x, y] of [[14, 20], [34, 9], [54, 23], [69, 12], [105, 27], [27, 31]])
            disc(x, y, 1, sun);
        disc(86, 21, 11, sun);
        disc(90, 17, 10, sky);
    } else if (choice === 'light') {
        disc(34, 21, 12, sun);
    } else {
        disc(60, 42, 19, sun);
    }

    color(ridge);
    cr.moveTo(0, 31);
    cr.curveTo(44, 29, 74, 66, 120, 43);
    cr.lineTo(120, 68);
    cr.lineTo(0, 68);
    cr.fill();
    color(hill);
    cr.moveTo(0, 57);
    cr.curveTo(56, 59, 72, 34, 120, 34);
    cr.lineTo(120, 68);
    cr.lineTo(0, 68);
    cr.fill();
}

export function appearancePicker(settings) {
    const box = new Gtk.Box({homogeneous: true, spacing: 6});
    const buttons = new Map();
    for (const [choice, label] of [['none', 'Schedule'], ['light', 'Light'], ['dark', 'Dark']]) {
        const preview = new Gtk.DrawingArea({content_height: 68});
        preview.set_draw_func((_area, cr, width, height) => {
            drawSky(cr, width, height, choice);
            cr.$dispose();
        });
        const content = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 6});
        content.append(preview);
        const caption = new Gtk.Box({halign: Gtk.Align.CENTER, spacing: 4});
        const check = new Gtk.Image({icon_name: 'object-select-symbolic', visible: false});
        caption.append(check);
        caption.append(new Gtk.Label({label}));
        content.append(caption);
        const button = new Gtk.ToggleButton({child: content, css_classes: ['flat']});
        button.update_property([Gtk.AccessibleProperty.LABEL], [label]);
        if (buttons.size)
            button.set_group(buttons.get('none'));
        button.connect('toggled', () => {
            check.visible = button.active;
            if (button.active && settings.get_string('temporary-override') !== choice)
                settings.set_string('temporary-override', choice);
        });
        buttons.set(choice, button);
        box.append(button);
    }
    return {
        box,
        select(choice) {
            buttons.get(choice).active = true;
        },
    };
}
