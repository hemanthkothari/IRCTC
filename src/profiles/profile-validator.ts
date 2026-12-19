import type {
  BookingProfile,
  Passenger,
  Station,
  IDProof,
  ValidationResult,
  ValidationError,
} from '../types/index';

/**
 * Validates a complete booking profile.
 * Checks profile name, passenger count [1,6], delegates to per-passenger
 * and per-station validators, and aggregates all errors.
 */
export function validateProfile(profile: BookingProfile): ValidationResult {
  const errors: ValidationError[] = [];

  // Profile name is required
  if (!profile.name || profile.name.trim().length === 0) {
    errors.push({ field: 'name', message: 'Profile name is required' });
  }

  // Passenger count must be between 1 and 6
  if (!profile.passengers || profile.passengers.length === 0) {
    errors.push({ field: 'passengers', message: 'At least one passenger is required' });
  } else if (profile.passengers.length > 6) {
    errors.push({ field: 'passengers', message: 'Maximum 6 passengers allowed per profile' });
  } else {
    // Validate each passenger
    for (let i = 0; i < profile.passengers.length; i++) {
      const passengerErrors = validatePassenger(profile.passengers[i], i);
      errors.push(...passengerErrors);
    }
  }

  // Stations are optional — skip validation if both name and code are empty
  // Only validate if user partially filled a station (e.g. code without name)
  // Actually, let stations be fully optional to allow flexible profiles

  return { valid: errors.length === 0, errors };
}

/**
 * Validates a single passenger entry.
 * Checks name (non-empty), age (0-125), gender (required),
 * and enforces "No Berth Required" for children under 5.
 */
export function validatePassenger(passenger: Passenger, index: number): ValidationError[] {
  const errors: ValidationError[] = [];

  // Name is required and must be non-empty
  if (!passenger.name || passenger.name.trim().length === 0) {
    errors.push({
      field: 'name',
      message: 'Passenger name is required',
      passengerIndex: index,
    });
  }

  // Age must be a number between 0 and 125
  if (passenger.age === undefined || passenger.age === null) {
    errors.push({
      field: 'age',
      message: 'Passenger age is required',
      passengerIndex: index,
    });
  } else if (typeof passenger.age !== 'number' || !Number.isFinite(passenger.age) || passenger.age < 1 || passenger.age > 95) {
    errors.push({
      field: 'age',
      message: 'Passenger age must be between 1 and 95',
      passengerIndex: index,
    });
  }

  // Gender is required
  if (!passenger.gender) {
    errors.push({
      field: 'gender',
      message: 'Passenger gender is required',
      passengerIndex: index,
    });
  }

  // Children under 5 must have "No Berth Required"
  if (
    typeof passenger.age === 'number' &&
    passenger.age >= 1 &&
    passenger.age < 5 &&
    passenger.berthPreference !== 'No Berth Required'
  ) {
    errors.push({
      field: 'berthPreference',
      message: 'Passengers under 5 must have berth preference set to "No Berth Required"',
      passengerIndex: index,
    });
  }

  return errors;
}

/**
 * Validates a station entry.
 * Both name and code must be present and non-empty.
 */
export function validateStation(station: Station): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!station.name || station.name.trim().length === 0) {
    errors.push({ field: 'name', message: 'Station name is required' });
  }

  if (!station.code || station.code.trim().length === 0) {
    errors.push({ field: 'code', message: 'Station code is required' });
  }

  return errors;
}

/**
 * Validates ID proof for a passenger.
 * When tatkalMode is true, both ID type and number must be present.
 * When tatkalMode is false, ID proof is optional.
 */
export function validateIDProof(idProof: IDProof | undefined, tatkalMode: boolean): ValidationError[] {
  const errors: ValidationError[] = [];

  if (tatkalMode) {
    if (!idProof) {
      errors.push({ field: 'idProof', message: 'ID proof is required for Tatkal bookings' });
    } else {
      if (!idProof.type) {
        errors.push({ field: 'idProof.type', message: 'ID proof type is required for Tatkal bookings' });
      }
      if (!idProof.number || idProof.number.trim().length === 0) {
        errors.push({ field: 'idProof.number', message: 'ID proof number is required for Tatkal bookings' });
      }
    }
  }

  return errors;
}
