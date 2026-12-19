import type { Passenger, BerthPreference } from '../../types';

interface PassengerFormProps {
  index: number;
  passenger: Passenger;
  onChange: (passenger: Passenger) => void;
  onRemove?: () => void;
}

const BERTH_OPTIONS: BerthPreference[] = [
  'Lower', 'Middle', 'Upper', 'Side Lower', 'Side Upper',
  'Window Side', 'Cabin', 'Coupe', 'No Preference', 'No Berth Required',
];

const FOOD_OPTIONS = ['Veg', 'Non-Veg', 'Veg with Egg', 'Jain', 'No Food'] as const;
const GENDER_OPTIONS = ['Male', 'Female', 'Transgender'] as const;
const ID_TYPES = ['Aadhaar', 'Passport', 'Voter ID', 'PAN Card', 'Driving License', 'Student ID'] as const;

export function PassengerForm({ index, passenger, onChange, onRemove }: PassengerFormProps) {
  const prefix = `pax-${index}`;
  const isChild = passenger.age > 0 && passenger.age < 5;

  const updateField = <K extends keyof Passenger>(field: K, value: Passenger[K]) => {
    const updated = { ...passenger, [field]: value };
    // Auto-set berth for children under 5
    if (field === 'age' && typeof value === 'number' && value > 0 && value < 5) {
      updated.berthPreference = 'No Berth Required';
    }
    onChange(updated);
  };

  return (
    <fieldset
      style={{ border: '1px solid #ddd', borderRadius: '4px', padding: '8px', marginBottom: '8px' }}
      aria-label={`Passenger ${index + 1}`}
    >
      <legend style={{ fontSize: '13px', fontWeight: '600', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>Passenger {index + 1}</span>
        {onRemove && (
          <button
            type="button"
            aria-label={`Remove passenger ${index + 1}`}
            onClick={onRemove}
            style={{ marginLeft: '8px', background: 'none', border: 'none', color: '#d32f2f', cursor: 'pointer', fontSize: '12px' }}
          >
            ✕ Remove
          </button>
        )}
      </legend>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 60px 90px', gap: '6px', marginBottom: '6px' }}>
        <div>
          <label htmlFor={`${prefix}-name`} style={labelStyle}>Name</label>
          <input
            id={`${prefix}-name`}
            type="text"
            value={passenger.name}
            onInput={(e) => updateField('name', (e.target as HTMLInputElement).value)}
            aria-required="true"
            style={inputStyle}
          />
        </div>
        <div>
          <label htmlFor={`${prefix}-age`} style={labelStyle}>Age</label>
          <input
            id={`${prefix}-age`}
            type="number"
            min="0"
            max="125"
            value={passenger.age}
            onInput={(e) => updateField('age', parseInt((e.target as HTMLInputElement).value) || 0)}
            aria-required="true"
            style={inputStyle}
          />
        </div>
        <div>
          <label htmlFor={`${prefix}-gender`} style={labelStyle}>Gender</label>
          <select
            id={`${prefix}-gender`}
            value={passenger.gender}
            onChange={(e) => updateField('gender', (e.target as HTMLSelectElement).value as Passenger['gender'])}
            style={inputStyle}
          >
            {GENDER_OPTIONS.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '6px' }}>
        <div>
          <label htmlFor={`${prefix}-berth`} style={labelStyle}>Berth Preference</label>
          <select
            id={`${prefix}-berth`}
            value={passenger.berthPreference}
            onChange={(e) => updateField('berthPreference', (e.target as HTMLSelectElement).value as BerthPreference)}
            disabled={isChild}
            aria-disabled={isChild}
            style={inputStyle}
          >
            {BERTH_OPTIONS.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          {isChild && <span style={{ fontSize: '10px', color: '#888' }}>Auto-set for children under 5</span>}
        </div>
        <div>
          <label htmlFor={`${prefix}-food`} style={labelStyle}>Food Choice</label>
          <select
            id={`${prefix}-food`}
            value={passenger.foodChoice}
            onChange={(e) => updateField('foodChoice', (e.target as HTMLSelectElement).value as Passenger['foodChoice'])}
            style={inputStyle}
          >
            {FOOD_OPTIONS.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </div>
      </div>

      <details style={{ marginTop: '4px' }}>
        <summary style={{ fontSize: '12px', cursor: 'pointer', color: '#1a73e8' }}>ID Proof (for Tatkal)</summary>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '4px' }}>
          <div>
            <label htmlFor={`${prefix}-id-type`} style={labelStyle}>ID Type</label>
            <select
              id={`${prefix}-id-type`}
              value={passenger.idProof?.type ?? ''}
              onChange={(e) => {
                const type = (e.target as HTMLSelectElement).value;
                if (type) {
                  updateField('idProof', { type: type as any, number: passenger.idProof?.number ?? '' });
                }
              }}
              style={inputStyle}
            >
              <option value="">Select…</option>
              {ID_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${prefix}-id-number`} style={labelStyle}>ID Number</label>
            <input
              id={`${prefix}-id-number`}
              type="text"
              value={passenger.idProof?.number ?? ''}
              onInput={(e) => {
                updateField('idProof', {
                  type: passenger.idProof?.type ?? 'Aadhaar',
                  number: (e.target as HTMLInputElement).value,
                });
              }}
              style={inputStyle}
            />
          </div>
        </div>
      </details>
    </fieldset>
  );
}

const labelStyle: Record<string, string> = { display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' };
const inputStyle: Record<string, string> = { width: '100%', padding: '4px', border: '1px solid #ccc', borderRadius: '3px', fontSize: '12px', boxSizing: 'border-box' };
