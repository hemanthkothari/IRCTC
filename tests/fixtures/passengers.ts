import type { SavedPassenger } from '../../src/types/model';

export function pax(i: number, over: Partial<SavedPassenger> = {}): SavedPassenger {
  return {
    id: `p${i}`,
    name: `Person ${i}`,
    age: 30 + i,
    gender: i % 2 ? 'Female' : 'Male',
    berthPreference: 'Lower',
    foodChoice: 'Veg',
    updatedAt: 0,
    ...over,
  };
}

export const JOURNEY = {
  sourceStation: { name: 'NEW DELHI', code: 'NDLS' },
  destinationStation: { name: 'MUMBAI CENTRAL', code: 'MMCT' },
  preferredClass: '3A' as const,
  preferredQuota: 'Tatkal' as const,
};
