/**
 * What booking needs to know about master data, in sch's own terms. The adapters in data/adapters map the owner
 * modules' public services to these shapes; when an owner moves to its own service, only the adapter changes.
 */
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

/** Local wall-clock range `HH:mm`–`HH:mm`; a day without hours is closed. */
export interface DayHours {
  open: string;
  close: string;
}

export type WeeklyHours = Record<Weekday, DayHours | null>;

export interface DealershipInfo {
  id: string;
  name: string;
  /** IANA time zone in which the opening hours are given. */
  timeZone: string;
  openingHours: WeeklyHours;
}

export interface TechnicianInfo {
  id: string;
  dealershipId: string;
  name: string;
  isActive: boolean;
  skills: string[];
}

export interface ServiceBayInfo {
  id: string;
  dealershipId: string;
  name: string;
  isActive: boolean;
}

export interface ServiceTypeInfo {
  id: string;
  name: string;
  durationMinutes: number;
  requiredSkillCode: string;
  isActive: boolean;
}
