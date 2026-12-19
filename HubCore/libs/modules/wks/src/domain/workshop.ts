export interface Technician {
  id: string;
  dealershipId: string;
  name: string;
  isActive: boolean;
  /** Skill codes, sorted. */
  skills: string[];
}

export interface ServiceBay {
  id: string;
  dealershipId: string;
  name: string;
  isActive: boolean;
}
