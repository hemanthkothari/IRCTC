import type { BookingProfileV2, SavedPassenger } from '../../src/types/model';

export function passenger(over: Partial<SavedPassenger> = {}): SavedPassenger {
  return {
    id: 'p1',
    name: 'Asha Rao',
    age: 34,
    gender: 'Female',
    berthPreference: 'Lower',
    foodChoice: 'Veg',
    nationality: 'IN',
    idProof: { type: 'Aadhaar', number: '123412341234' },
    updatedAt: 1,
    ...over,
  };
}

export function profile(over: Partial<BookingProfileV2> = {}): BookingProfileV2 {
  return {
    id: 'pr1',
    name: 'Home trip',
    createdAt: 1,
    updatedAt: 1,
    passengerIds: ['p1'],
    journey: {
      sourceStation: { name: 'NEW DELHI', code: 'NDLS' },
      destinationStation: { name: 'MUMBAI CENTRAL', code: 'MMCT' },
      preferredClass: '3A',
      preferredQuota: 'General',
    },
    preferredTrains: ['12952'],
    contact: { mobile: '', email: '' },
    payment: { method: '' },
    bookingOptions: { autoUpgradation: true, confirmBerthsOnly: false },
    ...over,
  };
}
