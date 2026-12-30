// Colours and sizes of the demo app. They belong to the product, not to the brand kit of the film.
export const theme = {
  appBg: '#F5F7FA',
  sidebarBg: '#FFFFFF',
  panel: '#FFFFFF',
  panelMuted: '#F0F3F8',
  border: '#E3E8EF',
  borderStrong: '#CDD5E0',
  text: '#101828',
  textMuted: '#546378',
  textSubtle: '#8A97A8',
  primary: '#1450E5',
  primarySoft: '#E8EEFD',
  primaryRing: '#9EBBFF',
  highlight: '#FFF1B8',
  highlightStrong: '#FFE27A',
  success: '#16A34A',
  successSoft: '#DCFCE7',
  radius: 10,
  radiusSm: 6,
  font: '"Inter", system-ui, sans-serif',
  fontDisplay: '"Space Grotesk", "Inter", system-ui, sans-serif',
  shadow: '0 1px 2px rgba(16,24,40,.04), 0 4px 16px rgba(16,24,40,.06)',
  shadowLg: '0 12px 40px rgba(16,24,40,.12)',
} as const;

/** The fixed size of the window in CSS pixels. Photos are taken at a multiple of it. */
export const APP_WIDTH = 1600;
export const APP_HEIGHT = 1000;
