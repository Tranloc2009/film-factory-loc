import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

const Base = ({size = 18, className, children}: IconProps & {children: React.ReactNode}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    {children}
  </svg>
);

export const IconDashboard = (p: IconProps) => <Base {...p}><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></Base>;
export const IconImport = (p: IconProps) => <Base {...p}><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 19h16"/></Base>;
export const IconClapper = (p: IconProps) => <Base {...p}><rect x="3" y="6" width="18" height="15" rx="2"/><path d="M3 10h18"/><path d="m7 6 3 4"/><path d="m14 6 3 4"/></Base>;
export const IconStoryboard = (p: IconProps) => <Base {...p}><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M15 4v16"/><path d="M3 12h18"/></Base>;
export const IconAssets = (p: IconProps) => <Base {...p}><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L5 20"/></Base>;
export const IconAudio = (p: IconProps) => <Base {...p}><path d="M4 10v4"/><path d="M8 6v12"/><path d="M12 3v18"/><path d="M16 7v10"/><path d="M20 10v4"/></Base>;
export const IconQueue = (p: IconProps) => <Base {...p}><path d="M4 6h16"/><path d="M4 12h10"/><path d="M4 18h10"/><path d="m17 14 4 2.5-4 2.5v-5Z"/></Base>;
export const IconFilms = (p: IconProps) => <Base {...p}><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m10 9 5 3-5 3V9Z"/></Base>;
export const IconAnalytics = (p: IconProps) => <Base {...p}><path d="M3 20h18"/><rect x="5" y="12" width="3" height="8" rx="0.8"/><rect x="10.5" y="8" width="3" height="12" rx="0.8"/><rect x="16" y="4" width="3" height="16" rx="0.8"/></Base>;
export const IconSettings = (p: IconProps) => <Base {...p}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></Base>;
export const IconCopy = (p: IconProps) => <Base {...p}><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></Base>;
export const IconCheck = (p: IconProps) => <Base {...p}><path d="m5 12 5 5L20 7"/></Base>;
export const IconAlert = (p: IconProps) => <Base {...p}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></Base>;
export const IconUpload = (p: IconProps) => <Base {...p}><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M4 19h16"/></Base>;
export const IconDownload = (p: IconProps) => <Base {...p}><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 19h16"/></Base>;
export const IconTrash = (p: IconProps) => <Base {...p}><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/></Base>;
export const IconPlay = (p: IconProps) => <Base {...p}><polygon points="6,4 20,12 6,20"/></Base>;
export const IconPause = (p: IconProps) => <Base {...p}><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></Base>;
export const IconShield = (p: IconProps) => <Base {...p}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></Base>;
