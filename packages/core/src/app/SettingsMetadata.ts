import {BoolMetaField} from '../meta/BoolMetaField';
import {ColorMetaField} from '../meta/ColorMetaField';
import {MetaField} from '../meta/MetaField';
import {ObjectMetaField} from '../meta/ObjectMetaField';
import {Vector2MetaField} from '../meta/Vector2MetaField';
import {Color} from '../types/Color';
import {Vector2} from '../types/Vector';

/**
 * Create a runtime representation of the settings metadata.
 */
export function createSettingsMetadata() {
  return new ObjectMetaField('Application Settings', {
    version: new MetaField('version', 1),
    appearance: new ObjectMetaField('Appearance', {
      color: new ColorMetaField('accent color', new Color('#33a6ff')).describe(
        'The accent color for the user interface. (Leave empty to use the default color)',
      ),
      font: new BoolMetaField('legacy font', false).describe(
        "Use the 'JetBrains Mono' font for the user interface.",
      ),
      coordinates: new BoolMetaField('coordinates', true).describe(
        'Display mouse coordinates within the preview window.',
      ),
      nodeCoordinates: new BoolMetaField('node coordinates', true).describe(
        'Display mouse coordinates local to the selected node within the preview window.',
      ),
    }),
    defaults: new ObjectMetaField('Defaults', {
      background: new ColorMetaField('background', null).describe(
        'The default background color used in new projects.',
      ),
      size: new Vector2MetaField(
        'resolution',
        new Vector2(1920, 1080),
      ).describe('The default resolution used in new projects.'),
    }),
  });
}

/**
 * A runtime representation of the settings metadata.
 */
export type SettingsMetadata = ReturnType<typeof createSettingsMetadata>;
