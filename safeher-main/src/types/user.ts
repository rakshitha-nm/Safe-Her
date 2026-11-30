/** Firestore: users/{uid} — owner-private. Never contains credentials. */
export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  phone: string;
  createdAt: number;
  updatedAt: number;
}

/** Fields a user may supply at registration. */
export interface RegistrationInput {
  name: string;
  email: string;
  phone: string;
  password: string;
}
