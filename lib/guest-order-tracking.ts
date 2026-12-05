import { createHash, randomBytes } from 'crypto';

export type GuestTrackingCredentials = {
  token: string;
  tokenHash: string;
};

export function createGuestTrackingCredentials(): GuestTrackingCredentials {
  const token = randomBytes(32).toString('base64url');

  return {
    token,
    tokenHash: hashGuestTrackingToken(token),
  };
}

export function hashGuestTrackingToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}
