/** Personal data lives only in this module (BR-CUS-02). */
export interface Customer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}

export interface Vehicle {
  id: string;
  customerId: string;
  /** Personal data: never logged, never put in lists, events or error params. */
  vin: string;
  make: string;
  model: string;
  year: number;
  registration: string | null;
}
