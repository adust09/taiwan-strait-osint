/**
 * Build-time switch for the public Cloudflare deployment.
 *
 * The Cloudflare Worker serves the civilian preparedness surface only; the
 * full analyst surface stays in the self-hosted / Docker app.
 */
export const CIVILIAN_ONLY_DEPLOYMENT = process.env.NEXT_PUBLIC_CIVILIAN_ONLY === '1';
