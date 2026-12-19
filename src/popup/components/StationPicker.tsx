import type { Station } from '../../types';

interface StationPickerProps {
  label: string;
  idPrefix: string;
  station: Station;
  onChange: (station: Station) => void;
}

export function StationPicker({ label, idPrefix, station, onChange }: StationPickerProps) {
  return (
    <fieldset style={{ border: '1px solid #ddd', borderRadius: '4px', padding: '6px', marginBottom: '6px' }}>
      <legend style={{ fontSize: '12px', fontWeight: '600' }}>{label}</legend>
      <div style={{ display: 'flex', gap: '6px' }}>
        <div style={{ flex: 1 }}>
          <label htmlFor={`${idPrefix}-name`} style={labelStyle}>Station Name</label>
          <input
            id={`${idPrefix}-name`}
            type="text"
            value={station.name}
            onInput={(e) => onChange({ ...station, name: (e.target as HTMLInputElement).value })}
            placeholder="e.g. NEW DELHI"
            style={inputStyle}
          />
        </div>
        <div style={{ width: '80px' }}>
          <label htmlFor={`${idPrefix}-code`} style={labelStyle}>Code</label>
          <input
            id={`${idPrefix}-code`}
            type="text"
            value={station.code}
            onInput={(e) => onChange({ ...station, code: (e.target as HTMLInputElement).value.toUpperCase() })}
            placeholder="NDLS"
            maxLength={5}
            style={inputStyle}
          />
        </div>
      </div>
    </fieldset>
  );
}

const labelStyle: Record<string, string> = { display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' };
const inputStyle: Record<string, string> = { width: '100%', padding: '4px', border: '1px solid #ccc', borderRadius: '3px', fontSize: '12px', boxSizing: 'border-box' };
