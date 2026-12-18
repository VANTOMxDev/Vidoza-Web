/**
 * Phase 04 — Website-to-Android handoff policy (pure, unit-tested).
 *
 * The optional "Continue in the Vidoza app" CTA is offered ONLY for
 * confirmed server-side limits, where running on the user's own device
 * / region / independent app engine can plausibly succeed:
 *   - region_restricted: the platform blocks the site server's region;
 *     the app runs from the user's region.
 *   - storage: the file exceeds the site's 500MB single-file limit;
 *     the app is the documented route for large files.
 *   - configuration_error: the site service itself is not configured;
 *     the app does not depend on that server configuration.
 *
 * Deliberately NOT offered (conservative): invalid_link,
 * content_private, content_deleted, unsupported_content,
 * try_another_link, quality_unavailable (content/link problems the app
 * cannot fix), authentication_required and platform_refused (both
 * conflate login-required / private / closed-group content with a
 * server block, so the app must not be presented as the fix),
 * rate_limit, timeout/connection/transfer/extraction faults (retry on
 * the site is the honest next step), and any unknown/missing code.
 */
export const APP_HANDOFF_CODES = [
  'region_restricted',
  'storage',
  'configuration_error',
] as const

export function shouldOfferAppHandoff(
  code: string | null | undefined,
): boolean {
  return (
    typeof code === 'string' &&
    (APP_HANDOFF_CODES as readonly string[]).includes(code)
  )
}

/**
 * Build the user-initiated handoff href for the ORIGINAL analysed URL.
 * On Android an intent URL opens com.vidoza.app with the link (the app
 * manifest already handles VIEW/BROWSABLE for the 8 platforms); if the
 * app is not installed, the browser fallback lands on
 * /install?url=<original>. Non-Android goes straight to that install
 * page. A non-HTTPS URL never becomes an intent — it only reaches the
 * install page, preserved as-is. Nothing here navigates by itself:
 * the caller renders a plain anchor the user chooses to tap.
 */
export function buildAppHandoffHref(
  url: string,
  isAndroid: boolean,
  origin: string,
): string {
  const installUrl = `/install?url=${encodeURIComponent(url)}`
  if (!isAndroid || !/^https:\/\//i.test(url)) return installUrl
  const rest = url.replace(/^https:\/\//i, '')
  if (!rest) return installUrl
  return (
    `intent://${rest}#Intent;scheme=https;package=com.vidoza.app;` +
    `S.browser_fallback_url=${encodeURIComponent(origin + installUrl)};end`
  )
}
