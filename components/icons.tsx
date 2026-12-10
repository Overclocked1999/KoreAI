/** Stroke icons, 16 px grid, drawn in currentColor. */

import type { SVGProps } from "react";

const P: Record<string, string> = {
  plus: "M8 3v10M3 8h10",
  search: "M7 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9ZM10.5 10.5 14 14",
  settings: "M8 5.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4ZM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4",
  chevronDown: "m4 6 4 4 4-4",
  chevronRight: "m6 4 4 4-4 4",
  chevronLeft: "m10 4-4 4 4 4",
  copy: "M5.5 5h7A1.5 1.5 0 0 1 14 6.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 13.5v-7A1.5 1.5 0 0 1 5.5 5ZM2 10.5v-8A1.5 1.5 0 0 1 3.5 1h8",
  check: "m3.5 8.5 3 3 6-7",
  refresh: "M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2v3.5H10",
  branch: "M4.5 2v12M4.5 10c0-3 7-2 7-6M11.5 2v2",
  edit: "M10.5 2.5l3 3L6 13H3v-3l7.5-7.5Z",
  trash: "M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4",
  attach: "m13.5 7.5-5.3 5.3a3.2 3.2 0 0 1-4.5-4.5l5.6-5.6a2.1 2.1 0 1 1 3 3l-5.6 5.6a1 1 0 0 1-1.4-1.4L10 5",
  send: "M8 13V3M4 7l4-4 4 4",
  stop: "M5 5h6v6H5z",
  globe: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM1.5 8h13M8 1.5c-2 2.2-2 10.8 0 13M8 1.5c2 2.2 2 10.8 0 13",
  bulb: "M6 12.5h4M6.5 14.5h3M8 1.5a4.5 4.5 0 0 0-2.5 8.2c.4.3.5.8.5 1.3v.5h4V11c0-.5.2-1 .5-1.3A4.5 4.5 0 0 0 8 1.5Z",
  close: "m4 4 8 8M12 4l-8 8",
  menu: "M2.5 4.5h11M2.5 8h11M2.5 11.5h7",
  code: "m5.5 4-3.5 4 3.5 4M10.5 4 14 8l-3.5 4",
  download: "M8 2v8M4.5 6.5 8 10l3.5-3.5M3 13.5h10",
  share: "M8 10V2M5 5l3-3 3 3M3 9v4.5h10V9",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  pin: "M9.5 2 14 6.5l-2.5 1-3 3 .5 3-1 1-3.5-3.5L2 13.5M5.5 9 2 5.5l1-1 3 .5 3-3 1-2.5",
  folder: "M2 4.5V12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1H8L6.5 3.5H3a1 1 0 0 0-1 1Z",
  file: "M4 1.5h5L12.5 5v9.5h-8.5zM9 1.5V5h3.5",
  image: "M2.5 3h11v10h-11zM2.5 11l3.5-3.5 3 3 2-2 2.5 2.5M10 6.2h.01",
  sun: "M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1",
  moon: "M13.5 9.5A6 6 0 0 1 6.5 2.5a6 6 0 1 0 7 7Z",
  sidebar: "M2 3h12v10H2zM6 3v10",
  key: "M10 1.5a4.5 4.5 0 0 0-4.2 6.1L1.5 12v2.5H4V13h1.5v-1.5H7l.9-.9A4.5 4.5 0 1 0 10 1.5ZM11 5h.01",
  eye: "M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5ZM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  link: "M6.5 9.5 9.5 6.5M7 4.5l1.3-1.3a2.8 2.8 0 0 1 4 4L11 8.5M9 11.5l-1.3 1.3a2.8 2.8 0 0 1-4-4L5 7.5",
  sparkle: "M8 1.5 9.3 6.7 14.5 8l-5.2 1.3L8 14.5 6.7 9.3 1.5 8l5.2-1.3Z",
  warning: "M8 2 1.5 13.5h13L8 2ZM8 6.5v3.5M8 12h.01",
  keyboard: "M1.5 4h13v8h-13zM4 6.5h.01M6.5 6.5h.01M9 6.5h.01M11.5 6.5h.01M4.5 9.5h7",
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 16, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={P[name]} />
    </svg>
  );
}

export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
      <rect width="26" height="26" rx="7" fill="var(--accent)" />
      <path d="M8 7v12M8 13l7-6M10.5 11l5.5 8" stroke="var(--accent-ink)" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
