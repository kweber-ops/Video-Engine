import React from 'react';

// Slim line icons of our own, so that the demo app needs no other package.
const paths = {
  search: (
    <>
      <circle cx="11" cy="11" r="7.5" />
      <path d="m20.5 20.5-4.2-4.2" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="5" rx="8.5" ry="3" />
      <path d="M3.5 5v14c0 1.7 3.8 3 8.5 3s8.5-1.3 8.5-3V5" />
      <path d="M3.5 12c0 1.7 3.8 3 8.5 3s8.5-1.3 8.5-3" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 6.5V12l3.5 2" />
    </>
  ),
  sliders: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  mail: (
    <>
      <rect x="2.5" y="4.5" width="19" height="15" rx="2" />
      <path d="m21.5 7-9.5 6-9.5-6" />
    </>
  ),
  contract: (
    <>
      <path d="M14.5 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7.5Z" />
      <path d="M14 2.5v5h5.5" />
      <path d="M15.5 13h-7M15.5 17h-7M10.5 9h-2" />
    </>
  ),
  manual: (
    <>
      <path d="M2.5 4.5h6a3.5 3.5 0 0 1 3.5 3.5v12.5a2.6 2.6 0 0 0-2.6-2.6H2.5z" />
      <path d="M21.5 4.5h-6A3.5 3.5 0 0 0 12 8v12.5a2.6 2.6 0 0 1 2.6-2.6h6.9z" />
    </>
  ),
  sheet: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M3 15h18M9 3v18" />
    </>
  ),
  arrowRight: <path d="M5 12h14M12.5 5.5 19 12l-6.5 6.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M4.5 12.5 10 18 19.5 7" />,
  sparkles: (
    <>
      <path d="M12 3.5 13.8 8.6 19 10.5l-5.2 1.9L12 17.5l-1.8-5.1L5 10.5l5.2-1.9z" />
      <path d="M19 3v3M17.5 4.5h3" />
    </>
  ),
  shield: <path d="M12 21.5s7.5-3.6 7.5-9.4V5.3L12 2.5 4.5 5.3v6.8c0 5.8 7.5 9.4 7.5 9.4z" />,
  server: (
    <>
      <rect x="2.5" y="3" width="19" height="7.5" rx="2" />
      <rect x="2.5" y="13.5" width="19" height="7.5" rx="2" />
      <path d="M6.5 6.75h.01M6.5 17.25h.01" />
    </>
  ),
  chevronRight: <path d="m9 6 6 6-6 6" />,
  quote: <path d="M7 7h4v5c0 2.5-1.5 4-4 4.5M14 7h4v5c0 2.5-1.5 4-4 4.5" />,
} as const;

export type IconName = keyof typeof paths;

export const Icon: React.FC<{name: IconName; size?: number; color?: string; strokeWidth?: number; style?: React.CSSProperties}> = ({
  name,
  size = 20,
  color = 'currentColor',
  strokeWidth = 1.8,
  style,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" style={{flexShrink: 0, ...style}}>
    {paths[name]}
  </svg>
);
