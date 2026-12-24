const PATHS = {
  move: 'M8 1.5v13M1.5 8h13M8 1.5 6 3.5M8 1.5l2 2M8 14.5l-2-2M8 14.5l2-2M1.5 8l2-2M1.5 8l2 2M14.5 8l-2-2M14.5 8l-2 2',
  turn: 'M13.2 6.2A5.6 5.6 0 1 0 13.4 9.6M13.6 2.6v3.8H9.8',
  resize: 'M2.5 9.5v4h4M2.5 13.5 13 3M9 2.5h4.5V7',
  undo: 'M5.5 3 2.5 6l3 3M2.5 6H9a4 4 0 0 1 0 8H6',
  redo: 'M10.5 3l3 3-3 3M13.5 6H7a4 4 0 0 0 0 8h3',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 9.8a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z',
  hidden: 'M2 6.5C3.4 8.6 5.5 9.8 8 9.8s4.6-1.2 6-3.3M4.2 9l-1.2 2M8 9.8v2.4M11.8 9l1.2 2',
  camera: 'M2 4.5h8v7H2zM10 7l4-2.2v6.4L10 9z',
  journey: 'M3.5 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM12.5 5.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM5 12h5.5a2.2 2.2 0 0 0 0-4.4h-5a2.2 2.2 0 0 1 0-4.4H11',
  light: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 1v1.6M8 13.4V15M1 8h1.6M13.4 8H15M3 3l1.2 1.2M11.8 11.8 13 13M13 3l-1.2 1.2M4.2 11.8 3 13',
  lamp: 'M6 11.2c0-1.4-2-2.2-2-4.7a4 4 0 0 1 8 0c0 2.5-2 3.3-2 4.7zM6.2 13.6h3.6',
  door: 'M3.5 14V2h9v12M2 14h12M10 8v.8',
  car: 'M1.8 11V8.4l1.7-.6L5 4.8h5l2 3 2.2.7V11M5.6 11h4.8M4.2 12.4a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8zM11.8 12.4a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8z',
  floorLamp: 'M5.4 2h5.2L12 6.5H4zM8 6.5V14M5.5 14h5',
  stop: 'M4 4h8v8H4z',
  more: 'M5 6.5 8 9.5l3-3',
  box: 'M8 1.8 13.5 5v6L8 14.2 2.5 11V5zM2.5 5 8 8.2 13.5 5M8 8.2v6',
  sphere: 'M8 13.8A5.8 5.8 0 1 0 8 2.2a5.8 5.8 0 0 0 0 11.6zM2.2 8c0 1.2 2.6 2.2 5.8 2.2s5.8-1 5.8-2.2',
  cylinder: 'M3.5 4.3v7.4c0 1 2 1.8 4.5 1.8s4.5-.8 4.5-1.8V4.3M8 6.1c2.5 0 4.5-.8 4.5-1.8S10.5 2.5 8 2.5s-4.5.8-4.5 1.8S5.5 6.1 8 6.1z',
  plane: 'M4.6 4.5h9.9l-3.1 7H1.5z',
  group: 'M2 3.5h4.2l1.5 1.8H14v7.2H2z',
  model: 'M8 10V2M5 5l3-3 3 3M2.5 9.5v4h11v-4',
  play: 'M4.5 2.8v10.4L13 8z',
  shape: 'M2.5 5.5h8v8h-8zM2.5 5.5l3-3h8v8l-3 3M10.5 5.5l3-3',
  look: 'M8 14A6 6 0 1 1 14 8c0 1.7-1.3 2.4-2.6 2.4H10c-1.4 0-1.6 1-1 1.8.5.8.2 1.8-1 1.8zM5 8.2v.1M6.4 5.2v.1M9.8 5.2v.1',
  animate: 'M1.5 11.5C5 11.5 5 4.5 8 4.5s3 7 6.5 7M8 6.3 9.8 4.5 8 2.7 6.2 4.5z',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, fill = 'none' }: { name: IconName; fill?: string }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true" fill={fill} stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
