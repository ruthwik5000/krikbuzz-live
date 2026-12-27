const paths = {
  live: <><path d="M2 12h3l2.2-6 4.2 12 2.3-6H22"/><path d="M4 4a11 11 0 0 0 0 16M20 4a11 11 0 0 1 0 16"/></>,
  score: <><path d="M6 3.5h12a2 2 0 0 1 2 2v15l-8-4-8 4v-15a2 2 0 0 1 2-2Z"/><path d="M8 8h8M8 11.5h8"/></>,
  predict: <><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><path d="m12 12 7-7M15 5h4v4"/></>,
  fans: <><path d="M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20"/><circle cx="9.5" cy="7.5" r="3.5"/><path d="M17 11a3.5 3.5 0 0 0 0-7M21 20v-1.5a4 4 0 0 0-3-3.87"/></>,
  ask: <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5 8 8 0 0 1-3-.58L4 20l1.6-4.3A7.5 7.5 0 1 1 20 11.5Z"/><path d="M10 9a2 2 0 1 1 3.2 1.6c-.8.6-1.2.9-1.2 2M12 15.5h.01"/></>,
  arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
  close: <><path d="m6 6 12 12M18 6 6 18"/></>,
  chevron: <path d="m9 18 6-6-6-6"/>,
  down: <path d="m6 9 6 6 6-6"/>,
  ball: <><circle cx="12" cy="12" r="8.5"/><path d="M7 5.3c2.3 1.6 3.9 4 4.5 6.7-.7 2.8-2.3 5.1-4.5 6.7M17 5.3c-2.3 1.6-3.9 4-4.5 6.7.7 2.8 2.3 5.1 4.5 6.7"/></>,
  mic: <><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/></>,
  send: <><path d="m21 3-7.4 18-3.5-7.1L3 10.4 21 3Z"/><path d="m10.1 13.9 4.5-4.5"/></>,
  crown: <><path d="m3 8 5 4 4-7 4 7 5-4-2 11H5L3 8Z"/><path d="M5 22h14"/></>,
  spark: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/></>,
  menu: <><path d="M4 7h16M4 12h16M4 17h16"/></>,
  check: <path d="m5 12 4 4L19 6"/>,
  clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  wifi: <><path d="M2 8.8a15 15 0 0 1 20 0M5 12a10.5 10.5 0 0 1 14 0m-11 3.2a6 6 0 0 1 8 0M12 19h.01"/></>,
  bolt: <path d="M13 2 4 14h7l-1 8 10-12h-7l0-8Z"/>,
  chart: <><path d="M4 20h16"/><rect x="6" y="11" width="3" height="6" rx="1"/><rect x="11" y="7" width="3" height="10" rx="1"/><rect x="16" y="13" width="3" height="4" rx="1"/></>,
  trophy: <><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M6 4h12v5a6 6 0 0 1-12 0V4Z"/><path d="M12 15v4M8 21h8"/></>,
  flame: <path d="M12 3c.5 3.5-1.5 5-1.5 7.5A3.5 3.5 0 0 0 14 14c1.2 0 2-.7 2.5-1.8C18.5 14 19 16 19 17.5A7 7 0 0 1 5 17c0-4 3-7 3.5-9.5C9.5 6 10.5 4.2 12 3Z"/>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></>,
  pin: <><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></>
};
export default function Icon({ name, size = 18, strokeWidth = 1.9, className = '' }) {
  return <svg aria-hidden="true" className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">{paths[name] || paths.ball}</svg>;
}
