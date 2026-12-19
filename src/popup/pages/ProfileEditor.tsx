import { useState, useEffect, useRef } from 'preact/hooks';
import type { BookingProfile, Passenger, TrainClass, Quota, ValidationError, ExtensionSettings } from '../../types';
import { messaging } from '../messaging';
import { PassengerForm } from '../components/PassengerForm';
import { StationPicker } from '../components/StationPicker';

interface ProfileEditorProps {
  profileId: string | null;
  onSave: () => void;
  onCancel: () => void;
}

const CLASS_OPTIONS: Array<{ value: TrainClass; label: string }> = [
  { value: '1A', label: 'AC First Class (1A)' },
  { value: '2A', label: 'AC 2 Tier (2A)' },
  { value: '3A', label: 'AC 3 Tier (3A)' },
  { value: '3E', label: 'AC 3 Economy (3E)' },
  { value: 'SL', label: 'Sleeper (SL)' },
  { value: 'CC', label: 'AC Chair Car (CC)' },
  { value: 'EC', label: 'Exec. Chair Car (EC)' },
  { value: 'EV', label: 'Vistadome AC (EV)' },
  { value: '2S', label: 'Second Sitting (2S)' },
  { value: 'FC', label: 'First Class (FC)' },
];
const QUOTA_OPTIONS: Quota[] = [
  'General', 'Tatkal', 'Premium Tatkal', 'Ladies', 'Lower Berth',
  'Senior Citizen', 'Physically Handicapped', 'Defence', 'Foreign Tourist', 'Duty Pass',
];
const PAYMENT_OPTIONS = ['UPI', 'Net Banking', 'Credit Card', 'Debit Card', 'Wallet'] as const;

function createEmptyPassenger(): Passenger {
  return { name: '', age: 25, gender: 'Male', berthPreference: 'No Preference', foodChoice: 'Veg' };
}

function createEmptyProfile(): BookingProfile {
  return {
    id: crypto.randomUUID?.() ?? `${Date.now()}`,
    name: '',
    isDefault: false,
    autoFillEnabled: true,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    passengers: [createEmptyPassenger()],
    journey: {
      sourceStation: { name: '', code: '' },
      destinationStation: { name: '', code: '' },
      preferredClass: '3A',
      preferredQuota: 'General',
    },
    preferredTrains: [],
    contact: { mobile: '', email: '' },
    payment: { method: 'UPI' },
    bookingOptions: { autoUpgradation: true, confirmBerthsOnly: false },
  };
}

/** Convert DD/MM/YYYY to YYYY-MM-DD for HTML date input */
function toHTMLDate(ddmmyyyy: string): string {
  const [dd, mm, yyyy] = ddmmyyyy.split('/');
  return `${yyyy}-${mm}-${dd}`;
}

/** Convert YYYY-MM-DD from HTML date input to DD/MM/YYYY */
function fromHTMLDate(yyyymmdd: string): string {
  const [yyyy, mm, dd] = yyyymmdd.split('-');
  return `${dd}/${mm}/${yyyy}`;
}

/** Get tomorrow's date in DD/MM/YYYY (IST) */
function getTomorrowDDMMYYYY(): string {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now.getTime() + istOffset + now.getTimezoneOffset() * 60 * 1000);
  const tomorrow = new Date(ist);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dd = String(tomorrow.getDate()).padStart(2, '0');
  const mm = String(tomorrow.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${tomorrow.getFullYear()}`;
}

/** Auto-generate profile name from journey details */
function generateProfileName(p: BookingProfile): string {
  const src = p.journey.sourceStation.code || p.journey.sourceStation.name;
  const dst = p.journey.destinationStation.code || p.journey.destinationStation.name;
  const cls = p.journey.preferredClass;
  const quota = p.journey.preferredQuota;
  const train = p.preferredTrains.length > 0 ? p.preferredTrains[0] : '';
  const date = p.journey.departureDate ?? '';

  const parts: string[] = [];
  if (train) parts.push(train);
  if (src && dst) parts.push(`${src}→${dst}`);
  else if (src) parts.push(src);
  else if (dst) parts.push(dst);
  if (cls) parts.push(cls);
  if (quota) parts.push(quota);
  if (date) parts.push(date);

  return parts.length > 0 ? parts.join(' | ') : '';
}

export function ProfileEditor({ profileId, onSave, onCancel }: ProfileEditorProps) {
  const [profile, setProfile] = useState<BookingProfile>(createEmptyProfile());
  const [errors, setErrors] = useState<ValidationError[]>([]);
  const [loading, setLoading] = useState(false);
  const [globalDefaults, setGlobalDefaults] = useState<Partial<ExtensionSettings>>({});
  const [autoName, setAutoName] = useState(true);
  const [showPwd, setShowPwd] = useState(false);
  const isEditing = profileId !== null;

  useEffect(() => {
    if (profileId) loadProfile(profileId);
    loadGlobalCredentials();
  }, [profileId]);

  // Auto-generate name when journey/train/class changes
  useEffect(() => {
    if (!autoName) return;
    const generated = generateProfileName(profile);
    if (generated && generated !== profile.name) {
      setProfile((prev) => ({ ...prev, name: generated }));
    }
  }, [
    profile.journey.sourceStation.code, profile.journey.sourceStation.name,
    profile.journey.destinationStation.code, profile.journey.destinationStation.name,
    profile.journey.preferredClass,
    profile.journey.preferredQuota,
    profile.journey.departureDate ?? '',
    profile.preferredTrains[0] ?? '',
    autoName,
  ]);

  async function loadProfile(id: string) {
    setLoading(true);
    const res = await messaging.getProfile(id);
    setLoading(false);
    if (res.success && res.data) {
      const loaded = res.data as BookingProfile;
      setProfile(loaded);
      // Keep auto-name on if the current name matches the generated pattern
      const gen = generateProfileName(loaded);
      setAutoName(loaded.name === gen);
    }
  }

  async function loadGlobalCredentials() {
    const res = await messaging.getSettings();
    if (res.success && res.data) {
      const g = res.data as ExtensionSettings;
      setGlobalDefaults(g);

      // Pre-fill new profile with global defaults
      if (!isEditing) {
        setProfile((prev) => ({
          ...prev,
          irctcUsername: prev.irctcUsername || g.globalIrctcUsername || undefined,
          irctcPassword: prev.irctcPassword || g.globalIrctcPassword || undefined,
          contact: {
            mobile: prev.contact.mobile || g.globalMobile || '',
            email: prev.contact.email || g.globalEmail || '',
          },
          payment: {
            method: prev.payment.method || g.globalPaymentMethod || 'UPI',
            paymentType: prev.payment.paymentType || g.globalPaymentType || undefined,
            gateway: prev.payment.gateway || g.globalPaymentGateway || undefined,
          },
          bookingOptions: {
            autoUpgradation: g.globalAutoUpgradation !== false,
            confirmBerthsOnly: g.globalConfirmBerthsOnly ?? false,
          },
        }));
      }
    }
  }

  const validate = (): ValidationError[] => {
    const errs: ValidationError[] = [];
    if (!profile.name.trim()) errs.push({ field: 'name', message: 'Profile name is required' });
    if (profile.passengers.length === 0) errs.push({ field: 'passengers', message: 'At least one passenger is required' });
    profile.passengers.forEach((p, i) => {
      if (!p.name.trim()) errs.push({ field: 'name', message: 'Passenger name is required', passengerIndex: i });
      if (p.age < 1 || p.age > 95) errs.push({ field: 'age', message: 'Age must be between 1 and 95', passengerIndex: i });
    });
    return errs;
  };

  const [saveStatus, setSaveStatus] = useState('');
  const [created, setCreated] = useState(isEditing); // track if profile has been created
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstLoad = useRef(true);

  // Auto-save profile 800ms after any change
  useEffect(() => {
    if (isFirstLoad.current) { isFirstLoad.current = false; return; }
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      let profileToSave = { ...profile };
      if (!profileToSave.name.trim()) {
        const gen = generateProfileName(profileToSave);
        if (gen) profileToSave = { ...profileToSave, name: gen };
      }
      // Need at least a name and one passenger with a name to auto-save
      if (!profileToSave.name.trim()) return;
      if (!profileToSave.passengers.some(p => p.name.trim())) return;

      setErrors([]);
      const res = await messaging.saveProfile({ ...profileToSave, updatedAt: Date.now() }, !created);
      if (res.success) {
        setCreated(true);
        setSaveStatus('✓ Saved');
        setTimeout(() => setSaveStatus(''), 1500);
      } else {
        setSaveStatus('');
        setErrors([{ field: 'save', message: res.error ?? 'Failed to save' }]);
      }
    }, 0);
    return () => { if (saveTimer.current) clearTimeout(saveTimer.current); };
  }, [profile]);

  const handleDone = () => onSave(); // just navigate back

  const addPassenger = () => {
    if (profile.passengers.length < 6)
      setProfile({ ...profile, passengers: [...profile.passengers, createEmptyPassenger()] });
  };
  const removePassenger = (i: number) => setProfile({ ...profile, passengers: profile.passengers.filter((_, idx) => idx !== i) });
  const updatePassenger = (i: number, p: Passenger) => { const ps = [...profile.passengers]; ps[i] = p; setProfile({ ...profile, passengers: ps }); };
  const getFieldErrors = (field: string, pi?: number): string[] => errors.filter((e) => e.field === field && e.passengerIndex === pi).map((e) => e.message);

  const globalUsername = globalDefaults.globalIrctcUsername ?? '';
  const effectiveUsername = profile.irctcUsername || globalUsername;
  const effectiveMobile = profile.contact.mobile || globalDefaults.globalMobile || '';
  const effectiveEmail = profile.contact.email || globalDefaults.globalEmail || '';
  const effectivePayment = profile.payment.method || globalDefaults.globalPaymentMethod || 'UPI';
  const effectiveAutoUpgrade = profile.bookingOptions?.autoUpgradation ?? globalDefaults.globalAutoUpgradation ?? true;
  const effectiveConfirmBerths = profile.bookingOptions?.confirmBerthsOnly ?? globalDefaults.globalConfirmBerthsOnly ?? false;

  if (loading && isEditing) return <p style={{ fontSize: '13px', color: '#666' }}>Loading profile…</p>;

  return (
    <div role="region" aria-label={isEditing ? 'Edit Profile' : 'Create Profile'}>
      <h2 style={{ margin: '0 0 12px', fontSize: '16px' }}>{isEditing ? 'Edit Profile' : 'New Profile'}</h2>

      {/* ===== 1. PROFILE NAME (auto-generated, at top) ===== */}
      <div style={{ marginBottom: '8px' }}>
        <label htmlFor="profile-name" style={labelStyle}>
          Profile Name
          <span style={{ fontWeight: '400', color: '#888', marginLeft: '4px', fontSize: '10px' }}>
            {autoName && !isEditing ? '(auto-generated from journey)' : ''}
          </span>
        </label>
        <input
          id="profile-name" type="text" value={profile.name}
          onInput={(e) => {
            setAutoName(false);
            setProfile({ ...profile, name: (e.target as HTMLInputElement).value });
          }}
          aria-required="true" aria-invalid={getFieldErrors('name').length > 0} style={inputStyle}
        />
        {getFieldErrors('name').map((msg) => <div key={msg} role="alert" style={errorStyle}>{msg}</div>)}
      </div>

      {/* ===== 2. IRCTC LOGIN ===== */}
      <div style={sectionStyle}>
        <span style={sectionTitle}>🔑 IRCTC Login</span>
        <label htmlFor="irctc-username" style={labelStyle}>
          IRCTC Username
          {!profile.irctcUsername && globalUsername && (
            <span style={{ fontWeight: '400', color: '#666', marginLeft: '4px' }}>(global: {globalUsername})</span>
          )}
        </label>
        <input id="irctc-username" type="text" value={profile.irctcUsername ?? ''} placeholder={globalUsername ? `Inherited: ${globalUsername}` : 'Set in Settings → IRCTC Credentials'} onInput={(e) => setProfile({ ...profile, irctcUsername: (e.target as HTMLInputElement).value || undefined })} style={inputStyle} />
        <div style={{ fontSize: '10px', color: '#888', marginTop: '2px', marginBottom: '6px' }}>Leave blank to use global. Effective: <strong>{effectiveUsername || 'none'}</strong></div>
        <label htmlFor="irctc-password" style={labelStyle}>
          IRCTC Password
          {!profile.irctcPassword && globalDefaults.globalIrctcPassword && (
            <span style={{ fontWeight: '400', color: '#666', marginLeft: '4px' }}>(using global)</span>
          )}
        </label>
        <div style={{ position: 'relative' }}>
          <input id="irctc-password" type={showPwd ? 'text' : 'password'} value={profile.irctcPassword ?? ''} placeholder={globalDefaults.globalIrctcPassword ? 'Inherited from global' : 'Set in Settings'} onInput={(e) => setProfile({ ...profile, irctcPassword: (e.target as HTMLInputElement).value || undefined })} style={{ ...inputStyle, paddingRight: '32px' }} />
          <button type="button" aria-label={showPwd ? 'Hide password' : 'Show password'} onClick={() => setShowPwd(!showPwd)} style={{ position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', fontSize: '14px', padding: '0 2px', lineHeight: '1' }}>{showPwd ? '🙈' : '👁'}</button>
        </div>
      </div>

      {/* ===== 2. JOURNEY PREFERENCES ===== */}
      <div style={sectionStyle}>
        <span style={sectionTitle}>🚂 Journey Preferences</span>

        {/* Train Number + Departure Date */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '6px' }}>
          <div>
            <label htmlFor="train-number" style={labelStyle}>Train Number</label>
            <input
              id="train-number" type="text"
              value={profile.preferredTrains[0] ?? ''}
              onInput={(e) => {
                const val = (e.target as HTMLInputElement).value.trim();
                setProfile({ ...profile, preferredTrains: val ? [val] : [] });
              }}
              placeholder="e.g. 12301"
              style={inputStyle}
            />
          </div>
          <div>
            <label htmlFor="departure-date" style={labelStyle}>
              Departure Date
            </label>
            <input
              id="departure-date" type="date"
              value={profile.journey.departureDate ? toHTMLDate(profile.journey.departureDate) : ''}
              onInput={(e) => {
                const val = (e.target as HTMLInputElement).value;
                setProfile({ ...profile, journey: { ...profile.journey, departureDate: val ? fromHTMLDate(val) : undefined } });
              }}
              style={inputStyle}
            />
          </div>
        </div>

        <StationPicker label="Source Station" idPrefix="src-station" station={profile.journey.sourceStation} onChange={(s) => setProfile({ ...profile, journey: { ...profile.journey, sourceStation: s } })} />
        <StationPicker label="Destination Station" idPrefix="dst-station" station={profile.journey.destinationStation} onChange={(s) => setProfile({ ...profile, journey: { ...profile.journey, destinationStation: s } })} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <div>
            <label htmlFor="pref-class" style={labelStyle}>Preferred Class</label>
            <select id="pref-class" value={profile.journey.preferredClass} onChange={(e) => setProfile({ ...profile, journey: { ...profile.journey, preferredClass: (e.target as HTMLSelectElement).value as TrainClass } })} style={inputStyle}>
              {CLASS_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="pref-quota" style={labelStyle}>Preferred Quota</label>
            <select id="pref-quota" value={profile.journey.preferredQuota} onChange={(e) => setProfile({ ...profile, journey: { ...profile.journey, preferredQuota: (e.target as HTMLSelectElement).value as Quota } })} style={inputStyle}>
              {QUOTA_OPTIONS.map((q) => <option key={q} value={q}>{q}</option>)}
            </select>
          </div>
        </div>
      </div>

      {/* ===== PASSENGERS ===== */}
      <div style={sectionStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <span style={sectionTitle}>👤 Passengers ({profile.passengers.length}/6)</span>
          <button type="button" aria-label="Add passenger" onClick={addPassenger} disabled={profile.passengers.length >= 6} style={smallBtnStyle}>+ Add</button>
        </div>
        {getFieldErrors('passengers').map((msg) => <div key={msg} role="alert" style={errorStyle}>{msg}</div>)}
        {profile.passengers.map((p, i) => (
          <PassengerForm key={i} index={i} passenger={p} onChange={(u) => updatePassenger(i, u)} onRemove={profile.passengers.length > 1 ? () => removePassenger(i) : undefined} />
        ))}
      </div>

      {/* Contact */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '8px' }}>
        <div>
          <label htmlFor="contact-mobile" style={labelStyle}>Mobile</label>
          <input id="contact-mobile" type="tel" value={profile.contact.mobile} placeholder={globalDefaults.globalMobile ? `Global: ${globalDefaults.globalMobile}` : ''} onInput={(e) => setProfile({ ...profile, contact: { ...profile.contact, mobile: (e.target as HTMLInputElement).value } })} style={inputStyle} />
        </div>
        <div>
          <label htmlFor="contact-email" style={labelStyle}>Email</label>
          <input id="contact-email" type="email" value={profile.contact.email} placeholder={globalDefaults.globalEmail ? `Global: ${globalDefaults.globalEmail}` : ''} onInput={(e) => setProfile({ ...profile, contact: { ...profile.contact, email: (e.target as HTMLInputElement).value } })} style={inputStyle} />
        </div>
      </div>
      {(globalDefaults.globalMobile || globalDefaults.globalEmail) && !profile.contact.mobile && !profile.contact.email && (
        <div style={{ fontSize: '10px', color: '#888', marginBottom: '8px', marginTop: '-4px' }}>Leave blank to use global values.</div>
      )}

      {/* Payment */}
      <div style={{ marginBottom: '8px' }}>
        <label htmlFor="payment-method" style={labelStyle}>Payment Method</label>
        <select id="payment-method" value={profile.payment.method} onChange={(e) => setProfile({ ...profile, payment: { ...profile.payment, method: (e.target as HTMLSelectElement).value as any } })} style={inputStyle}>
          {PAYMENT_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '6px' }}>
          <div>
            <label htmlFor="payment-type" style={labelStyle}>Payment Type</label>
            <select id="payment-type" value={profile.payment.paymentType ?? globalDefaults.globalPaymentType ?? 'BHIM/UPI/USSD'} onChange={(e) => setProfile({ ...profile, payment: { ...profile.payment, paymentType: (e.target as HTMLSelectElement).value as any } })} style={inputStyle}>
              <option value="BHIM/UPI/USSD">BHIM/UPI/USSD</option>
              <option value="Non Banking/Wallets">Non Banking/Wallets</option>
              <option value="Debit/Credit Card">Debit/Credit Card</option>
              <option value="International Cards">International Cards</option>
            </select>
          </div>
          <div>
            <label htmlFor="payment-gateway" style={labelStyle}>Payment Gateway</label>
            <input id="payment-gateway" type="text" value={profile.payment.gateway ?? ''} placeholder={globalDefaults.globalPaymentGateway ? `Global: ${globalDefaults.globalPaymentGateway}` : 'e.g. PAYTM, GPAY'} onInput={(e) => setProfile({ ...profile, payment: { ...profile.payment, gateway: (e.target as HTMLInputElement).value || undefined } })} style={inputStyle} />
          </div>
        </div>
      </div>

      {/* Booking Options */}
      <div style={{ marginBottom: '12px' }}>
        <div style={{ ...labelStyle, marginBottom: '6px' }}>Booking Options</div>
        <label style={checkboxLabel}><input type="checkbox" checked={effectiveAutoUpgrade} onChange={(e) => setProfile({ ...profile, bookingOptions: { ...profile.bookingOptions, autoUpgradation: (e.target as HTMLInputElement).checked } })} aria-label="Consider for Auto Upgradation" /> Consider for Auto Upgradation</label>
        <label style={checkboxLabel}><input type="checkbox" checked={effectiveConfirmBerths} onChange={(e) => setProfile({ ...profile, bookingOptions: { ...profile.bookingOptions, confirmBerthsOnly: (e.target as HTMLInputElement).checked } })} aria-label="Book only if confirm berths are allotted" /> Book only if confirm berths are allotted</label>
      </div>

      {/* Errors */}
      {getFieldErrors('save').map((msg) => <div key={msg} role="alert" style={errorStyle}>{msg}</div>)}

      {/* Auto-save status + Done */}
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <button type="button" aria-label="Done" onClick={handleDone} style={primaryBtnStyle}>← Done</button>
        {saveStatus && <span style={{ fontSize: '11px', color: '#2e7d32' }}>{saveStatus}</span>}
      </div>
    </div>
  );
}

const sectionStyle: Record<string, string> = { marginBottom: '10px', padding: '8px', background: '#fafafa', borderRadius: '6px', border: '1px solid #eee' };
const sectionTitle: Record<string, string> = { fontSize: '13px', fontWeight: '600', display: 'block', marginBottom: '6px' };
const labelStyle: Record<string, string> = { display: 'block', fontSize: '11px', fontWeight: '600', marginBottom: '2px' };
const inputStyle: Record<string, string> = { width: '100%', padding: '4px', border: '1px solid #ccc', borderRadius: '3px', fontSize: '12px', boxSizing: 'border-box' };
const checkboxLabel: Record<string, string> = { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', marginBottom: '6px', cursor: 'pointer' };
const primaryBtnStyle: Record<string, string> = { padding: '8px 16px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' };
const secondaryBtnStyle: Record<string, string> = { padding: '8px 16px', background: '#f5f5f5', border: '1px solid #ccc', borderRadius: '4px', cursor: 'pointer', fontSize: '13px' };
const smallBtnStyle: Record<string, string> = { padding: '4px 8px', background: '#f5f5f5', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer', fontSize: '11px' };
const errorStyle: Record<string, string> = { color: '#d32f2f', fontSize: '11px', marginTop: '2px' };
