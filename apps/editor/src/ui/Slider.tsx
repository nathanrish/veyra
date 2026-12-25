/** A value that is found by trying, with what it is now beside it. */
export function Slider({ label, value, min, max, step, text, disabled, onChange, onDone }: {
  label: string; value: number; min: number; max: number; step: number; text: string; disabled?: boolean; onChange: (v: number) => void; onDone?: () => void;
}) {
  // A label belongs to the first of these inside it.
  return <label className="look act-slider">{label}<input type="range" aria-valuetext={text} {...{ min, max, step, value, disabled }} onPointerUp={onDone} onBlur={onDone} onChange={(e) => onChange(Number(e.target.value))} /><output>{text}</output></label>;
}
