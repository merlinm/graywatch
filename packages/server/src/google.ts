/*
 * Google sign-in (OpenID Connect, authorization code flow).
 *
 * The browser goes to Google with a random `state`, also kept in a short
 * HttpOnly cookie; Google sends it back with a code, which the server
 * trades for an ID token straight from Google's token endpoint. A token
 * fetched that way, over TLS from Google itself, needs no signature check
 * (Google's own guidance); its audience, issuer, expiry and verified email
 * are still checked.
 */

export interface GoogleOptions {
  clientId: string;
  clientSecret: string;
  /** Where the site is reached, e.g. https://play.example.com (no trailing slash). */
  publicUrl: string;
  /** Who may sign in: emails, or "@domain" for a whole domain. Empty: anyone with a Google account. */
  allow?: string[];
  /** For tests: Google's token endpoint. */
  tokenUrl?: string;
}

export interface GooglePerson {
  subject: string;
  email: string;
  name: string;
}

export class SignInError extends Error {}

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

export const callbackUrl = (g: GoogleOptions) => `${g.publicUrl}/api/auth/google/callback`;

/** Where to send the browser to sign in. */
export function authUrl(g: GoogleOptions, state: string): string {
  const q = new URLSearchParams({
    client_id: g.clientId,
    redirect_uri: callbackUrl(g),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return `${AUTH_URL}?${q}`;
}

/** Trades Google's code for the person signing in. */
export async function exchange(g: GoogleOptions, code: string, now = Date.now()): Promise<GooglePerson> {
  const res = await fetch(g.tokenUrl ?? TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: g.clientId,
      client_secret: g.clientSecret,
      redirect_uri: callbackUrl(g),
      grant_type: 'authorization_code',
    }),
  });
  if (!res.ok) throw new SignInError(`Google refused the sign-in (${res.status})`);
  const body = (await res.json()) as { id_token?: string };
  const claims = decodeIdToken(body.id_token);
  if (claims.aud !== g.clientId) throw new SignInError('the sign-in was meant for another site');
  if (!ISSUERS.includes(String(claims.iss))) throw new SignInError('the sign-in did not come from Google');
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < now) throw new SignInError('the sign-in has expired; try again');
  if (typeof claims.sub !== 'string' || !claims.sub) throw new SignInError('Google sent no account id');
  const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
  if (!email || claims.email_verified !== true) throw new SignInError('your Google account has no verified email');
  if (!allowed(g.allow ?? [], email)) throw new SignInError(`${email} is not invited to this Graywatch`);
  return { subject: claims.sub, email, name: typeof claims.name === 'string' ? claims.name : '' };
}

function decodeIdToken(token: unknown): Record<string, unknown> {
  const part = typeof token === 'string' ? token.split('.')[1] : undefined;
  if (!part) throw new SignInError('Google sent no ID token');
  try {
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new SignInError('Google sent an unreadable ID token');
  }
}

export function allowed(list: string[], email: string): boolean {
  if (!list.length) return true;
  return list.some((x) => (x.startsWith('@') ? email.endsWith(x) : email === x));
}

/** GRAYWATCH_ALLOWED_EMAILS: comma- or space-separated, case ignored. */
export const parseAllow = (s: string | undefined) =>
  (s ?? '')
    .split(/[\s,]+/)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
