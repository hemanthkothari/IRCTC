import { useState, useEffect } from 'preact/hooks';
import type { BookingProfile } from '../../types';
import { messaging } from '../messaging';

interface ProfileListProps {
  onEdit: (id: string) => void;
  onCreate: () => void;
  onSettings: () => void;
  onTatkal: () => void;
  onNotifications: () => void;
  onExportImport: () => void;
}

interface ProfileSummary {
  id: string;
  name: string;
  isDefault: boolean;
  passengerCount: number;
  autoFillEnabled: boolean;
}

export function ProfileList({ onEdit, onCreate }: ProfileListProps) {
  const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
  const [fullProfiles, setFullProfiles] = useState<Record<string, BookingProfile>>({});
  const [loading, setLoading] = useState(true);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  useEffect(() => { loadProfiles(); }, []);

  async function loadProfiles() {
    setLoading(true);
    const res = await messaging.listProfiles();
    if (res.success && res.data) {
      const summaries = res.data as ProfileSummary[];
      setProfiles(summaries);
      // Fetch full details for each profile
      const full: Record<string, BookingProfile> = {};
      for (const s of summaries) {
        const r = await messaging.getProfile(s.id);
        if (r.success && r.data) full[s.id] = r.data as BookingProfile;
      }
      setFullProfiles(full);
    }
    setLoading(false);
  }

  const handleDelete = async (id: string) => {
    const res = await messaging.deleteProfile(id);
    if (res.success) setProfiles((prev) => prev.filter((p) => p.id !== id));
    setDeleteConfirm(null);
  };

  const handleActivate = async (id: string) => {
    // Set as default AND enable auto-fill for this one, disable all others
    await messaging.setDefaultProfile(id);
    // Update each profile's autoFillEnabled via save
    for (const p of profiles) {
      const shouldEnable = p.id === id;
      if (p.autoFillEnabled !== shouldEnable) {
        const fullProfile = await messaging.getProfile(p.id);
        if (fullProfile.success && fullProfile.data) {
          const updated = { ...(fullProfile.data as any), autoFillEnabled: shouldEnable };
          await messaging.saveProfile(updated, false);
        }
      }
    }
    // Refresh list
    await loadProfiles();
  };

  const handleDeactivate = async (id: string) => {
    const fullProfile = await messaging.getProfile(id);
    if (fullProfile.success && fullProfile.data) {
      const updated = { ...(fullProfile.data as any), autoFillEnabled: false, isDefault: false };
      await messaging.saveProfile(updated, false);
    }
    await loadProfiles();
  };

  const activeProfile = profiles.find((p) => p.autoFillEnabled && p.isDefault);

  return (
    <div role="region" aria-label="Booking Profiles">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <h2 style={{ margin: 0, fontSize: '16px' }}>Booking Profiles</h2>
        <button type="button" aria-label="Create new profile" onClick={onCreate} style={primaryBtnStyle}>+ New Profile</button>
      </div>

      {/* Active profile indicator */}
      {activeProfile && (
        <div style={{ padding: '6px 10px', background: '#e8f5e9', borderRadius: '4px', marginBottom: '10px', fontSize: '12px', color: '#2e7d32', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ fontSize: '14px' }}>✅</span>
          Active: {activeProfile.name}
        </div>
      )}
      {!activeProfile && profiles.length > 0 && (
        <div style={{ padding: '6px 10px', background: '#fff3e0', borderRadius: '4px', marginBottom: '10px', fontSize: '12px', color: '#e65100' }}>
          ⚠ No active profile — auto-fill is disabled. Activate a profile below.
        </div>
      )}

      {loading && <p style={{ fontSize: '13px', color: '#666' }}>Loading profiles…</p>}

      {!loading && profiles.length === 0 && (
        <div style={{ textAlign: 'center', padding: '20px', color: '#666' }}>
          <p style={{ fontSize: '13px' }}>No profiles yet.</p>
          <button type="button" aria-label="Create your first profile" onClick={onCreate} style={primaryBtnStyle}>Create Your First Profile</button>
        </div>
      )}

      <ul role="list" aria-label="Profile list" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {profiles.map((profile) => {
          const isActive = profile.isDefault && profile.autoFillEnabled;
          return (
            <li key={profile.id} role="listitem" style={{
              padding: '10px',
              border: isActive ? '2px solid #4CAF50' : '1px solid #ddd',
              borderRadius: '6px',
              marginBottom: '6px',
              background: isActive ? '#f1f8e9' : '#fff',
            }}>
              {/* Top row: name + activate button */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <div style={{ flex: 1 }}>
                  <strong style={{ fontSize: '13px' }}>{profile.name}</strong>
                  {isActive && <span style={{ marginLeft: '6px', fontSize: '10px', color: '#2e7d32', fontWeight: '700', background: '#c8e6c9', padding: '1px 6px', borderRadius: '8px' }}>ACTIVE</span>}
                </div>
                <button
                  type="button"
                  aria-label={isActive ? `Deactivate ${profile.name}` : `Activate ${profile.name}`}
                  onClick={() => isActive ? handleDeactivate(profile.id) : handleActivate(profile.id)}
                  style={{
                    padding: '4px 10px',
                    background: isActive ? '#4CAF50' : '#fff',
                    color: isActive ? '#fff' : '#4CAF50',
                    border: '1px solid #4CAF50',
                    borderRadius: '14px',
                    cursor: 'pointer',
                    fontSize: '10px',
                    fontWeight: '600',
                  }}
                >
                  {isActive ? '● Active' : '○ Activate'}
                </button>
              </div>

              {/* Profile details */}
              {(() => {
                const fp = fullProfiles[profile.id];
                if (!fp) return null;
                const genderShort = (g: string) => g === 'Male' ? 'M' : g === 'Female' ? 'F' : 'T';
                return (
                  <div style={{ fontSize: '11px', color: '#555', lineHeight: '1.5' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px' }}>
                      <tbody>
                        {fp.passengers.map((p, i) => (
                          <tr key={i}>
                            <td style={{ padding: '1px 4px 1px 0', whiteSpace: 'nowrap' }}>{p.name}</td>
                            <td style={{ padding: '1px 4px', textAlign: 'center' }}>{p.age}</td>
                            <td style={{ padding: '1px 4px', textAlign: 'center' }}>{genderShort(p.gender)}</td>
                            <td style={{ padding: '1px 0 1px 4px', color: '#888' }}>{p.berthPreference}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div style={{ marginTop: '2px', color: '#777' }}>
                      📱 {fp.contact.mobile || '—'} &nbsp; ✉ {fp.contact.email || '—'}
                    </div>
                    <div style={{ color: '#777' }}>
                      💳 {fp.payment.method}{fp.payment.paymentType ? ` / ${fp.payment.paymentType}` : ''}{fp.payment.gateway ? ` (${fp.payment.gateway})` : ''}
                    </div>
                    <div style={{ color: '#777' }}>
                      {fp.bookingOptions?.autoUpgradation ? '✅ Auto Upgrade' : '❌ No Upgrade'}
                      {' · '}
                      {fp.bookingOptions?.confirmBerthsOnly ? '✅ Confirm Only' : '❌ WL Allowed'}
                    </div>
                  </div>
                );
              })()}

              {/* Bottom row: edit/delete */}
              <div style={{ display: 'flex', gap: '4px', marginTop: '4px' }}>
                <button type="button" aria-label={`Edit ${profile.name}`} onClick={() => onEdit(profile.id)} style={smallBtnStyle}>Edit</button>
                {deleteConfirm === profile.id ? (
                  <span style={{ display: 'flex', gap: '2px' }}>
                    <button type="button" aria-label={`Confirm delete ${profile.name}`} onClick={() => handleDelete(profile.id)} style={{ ...smallBtnStyle, background: '#d32f2f', color: '#fff' }}>Confirm</button>
                    <button type="button" aria-label="Cancel delete" onClick={() => setDeleteConfirm(null)} style={smallBtnStyle}>Cancel</button>
                  </span>
                ) : (
                  <button type="button" aria-label={`Delete ${profile.name}`} onClick={() => setDeleteConfirm(profile.id)} style={{ ...smallBtnStyle, color: '#d32f2f' }}>Delete</button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const primaryBtnStyle: Record<string, string> = { padding: '6px 12px', background: '#1a73e8', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' };
const smallBtnStyle: Record<string, string> = { padding: '4px 8px', background: '#f5f5f5', border: '1px solid #ccc', borderRadius: '3px', cursor: 'pointer', fontSize: '11px' };
