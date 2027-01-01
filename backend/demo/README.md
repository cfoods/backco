# Website API demo

Mount this router at `/demo`. The server also redirects the old site-specific bookmarks. The existing home, business APIs and admin keep their routes.

Deploy the LEMRO service update first, then restart Backco's Express server with Node 20 or newer. The HTTPS proxy must preserve `/demo` and all paths below it. Browser requests use the canonical origin `https://backco.us`. Server requests go only to `https://lemro.us`.

Open **LEMRO Admin → Demos → Website & API demo**. Choose PROJECT X or another saved demo or website. Select **Open API demo**. The browser receives a single-use handoff and a short-lived HttpOnly cookie limited to that target. A direct visit displays instructions. Different sites can be tested in parallel tabs.

No credentials are required on Backco for delegated checks. For installed-key checks, set the server secret `LEMRO_DEMO_KEYS` to a JSON object mapping individual target IDs to their assigned website or demo keys. Each identifier is shown in Website key details. For a single installation, `LEMRO_WEBSITE_TARGET` and `LEMRO_WEBSITE_KEY` can be paired. A key without an explicit target is ignored. Restart the process after a change and launch a new session.

Only the session exchange receives an installed key. The gateway uses the scoped test session for sales. Keep credentials out of browser code, logs and source control. No payment provider secrets are required on this server.

Run `node --test test/demo.test.js` from the backend directory for local tests. The upstream in the tests is a loopback fixture.
