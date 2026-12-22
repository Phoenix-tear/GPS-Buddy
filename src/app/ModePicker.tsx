import { MODES, type Mode } from '../core/model';
import { Icon } from '../ui/icons';
import { MODE_INFO } from './labels';

export function ModePicker({ value, onChange }: { value: Mode; onChange: (m: Mode) => void }) {
  return (
    <div className="modes" role="radiogroup" aria-label="How do you travel?">
      {MODES.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={m === value} onClick={() => onChange(m)}>
          <Icon name={MODE_INFO[m].icon} />
          {MODE_INFO[m].label}
        </button>
      ))}
    </div>
  );
}
