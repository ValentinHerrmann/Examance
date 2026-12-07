/** Icons Font Awesome Free lacks, in its `IconDefinition` shape so `ui/Icon` draws them like any other. */
import type { IconDefinition, IconName } from '@fortawesome/free-solid-svg-icons';

/** "Crop rotate", the straighten tool of phone photo editors; path from Material Icons `crop_rotate` (Google, Apache License 2.0). */
export const faCropRotate: IconDefinition = {
  prefix: 'fas',
  iconName: 'crop-rotate' as IconName,
  icon: [
    24,
    24,
    [],
    '',
    'M7.47 21.49C4.2 19.93 1.86 16.76 1.5 13H0c.51 6.16 5.66 11 11.95 11l.66-.03-3.81-3.82-1.33 1.34zM12.05 0l-.66.03 3.81 3.81 1.33-1.33c3.27 1.55 5.61 4.72 5.96 8.48h1.5C23.49 4.84 18.34 0 12.05 0zM16 14h2V8c0-1.11-.9-2-2-2h-6v2h6v6zm-8 2V4H6v2H4v2h2v8c0 1.1.89 2 2 2h8v2h2v-2h2v-2H8z',
  ],
};
