export interface ServiceType {
  id: string;
  code: string;
  name: string;
  /** Positive multiple of 15 (BR-CAT-01). */
  durationMinutes: number;
  /** wks skill code (BR-CAT-02). */
  requiredSkillCode: string;
  isActive: boolean;
}
