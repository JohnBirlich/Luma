import assert from 'node:assert/strict';
import test from 'node:test';
import { liquidGlassEnabled, readAppearance, scheduledTheme, widgetScene, THEMES } from '../src/shared/customization.js';
import { glassLightMotion } from '../src/player/useLiquidGlassMotion.js';

test('existing profiles retain MacOS glass only unless they opt in elsewhere', () => {
  for (const theme of Object.keys(THEMES)) {
    assert.equal(liquidGlassEnabled(readAppearance({ theme })), theme === 'macos');
  }
});

test('each theme remembers its own toggle and scheduled themes use their own value', () => {
  const appearance = readAppearance({ theme: 'macos', dayTheme: 'ocean', autoTheme: true, liquidGlass: { macos: false, ocean: true, unknown: true, pine: 1 } });
  assert.deepEqual(appearance.liquidGlass, { macos: false, ocean: true });
  assert.equal(liquidGlassEnabled({ ...appearance, theme: scheduledTheme(appearance, 14) }), true);
  assert.equal(liquidGlassEnabled({ ...appearance, theme: scheduledTheme(appearance, 22) }), false);
  assert.deepEqual(readAppearance(JSON.parse(JSON.stringify(appearance))).liquidGlass, appearance.liquidGlass);
  assert.deepEqual(readAppearance({ liquidGlass: Object.create({ macos: false }) }).liquidGlass, {});
});

test('movement controls a bounded highlight rather than window geometry', () => {
  assert.deepEqual(glassLightMotion(0, 0), { x: 48, y: 34, energy: 0.26 });
  assert.deepEqual(glassLightMotion(-500, 300), { x: 8, y: 54, energy: 0.7 });
  assert.deepEqual(glassLightMotion(500, -300), { x: 88, y: 14, energy: 0.7 });
  assert.equal(glassLightMotion(Number.NaN, 2), null);
  assert.equal(glassLightMotion(2, Number.POSITIVE_INFINITY), null);
});

test('widget scenes survive layout changes, scheduled switches and legacy profiles', () => {
  const standard = readAppearance({ widgetEffect: 'off' });
  assert.equal(widgetScene(standard, 'macos'), 'liquid');
  assert.equal(widgetScene(standard, 'amber'), 'off');
  const edited = readAppearance({ ...standard, theme: 'macos', macosWidgetEffect: 'waves' });
  assert.equal(widgetScene(edited, 'macos'), 'waves');
  assert.equal(widgetScene(edited, 'amber'), 'off');
  assert.equal(widgetScene(readAppearance({ theme: 'macos', widgetEffect: 'off' }), 'macos'), 'off');
  assert.equal(widgetScene(readAppearance({ widgetEffect: 'track-art' }), 'macos'), 'track-art');
  assert.equal(widgetScene(readAppearance({ macosWidgetEffect: 'invalid' }), 'macos'), 'liquid');
});
