# Livingston dashboard

This router owns only `/livingston` and its children. [backco.us/livingston](https://backco.us/livingston) redirects to [the dashboard](https://backco.us/livingston/demo). The existing home, admin and business API routes stay separate.

Use Node 20 or newer. Deploy the LEMRO diagnostics service first, then restart Backco’s existing Express server. Pass the entire Livingston prefix to Express without rewriting it. The canonical browser origin is `https://backco.us`. The server needs outbound HTTPS to `lemro.us`.

Launch from the signed-in owner’s **Golf sites** page in LEMRO Admin. Choose Livingston, **Run website diagnostics**, then **Open Backco**. A direct visitor sees instructions. The grant is single use and the session cookie expires after 30 minutes.

Set the optional server environment variable `LEMRO_WEBSITE_KEY` to the assigned LEMRO website key to verify a real installation, then restart the process and launch a new session. If absent, the page clearly identifies a delegated test. An invalid configured key blocks the check.

Keep keys out of source control, browser code and logs. The website needs no Stripe credentials. The diagnostics page uses a separate practice desk for actions. External payment testing requires an explicit click and a test account configured in LEMRO.

From the backend directory run `node --test test/livingston.test.js` for the loopback checks. No service credentials are required.
