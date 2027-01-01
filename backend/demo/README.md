# Backco website demo

Deploy [LEMRO](https://lemro.us/update) first, then [Backco](https://backco.us/update). Both the page and its handlers live in the Backco backend. Keep the existing Nginx rules forwarding `/demo` and `/demo/*` to the same Express service on port 3000, preserving the full path. Use Node 20 or newer.

## Connect a website

In [Golf courses](https://lemro.us/admin/#/courses), open the course’s **Website access**. Pair its website target (`site-` followed by the website ID) and its key in the Backco backend environment as `LEMRO_WEBSITE_TARGET` and `LEMRO_WEBSITE_KEY`. Use a regular course and website, even for PROJECT X. No Stripe settings are needed. Keep keys out of source control, the browser and screenshots.

The existing `LEMRO_DEMO_KEYS` JSON map is also supported. A matching entry takes precedence over the single key. With only one regular website in the map, that site is selected by default. With multiple sites, specify the target. Restart the backend after an environment change with `pm2 restart backco-backend --update-env`.

## Test the connection

1. Open [backco.us/demo](https://backco.us/demo) directly. Check **Website key verified** and the site name. Only the installed website key can make this check pass. If the site needs a course link, confirm the course in **LEMRO Admin → Money**.
2. In the installed **Golf app → Website and app**, sign in as a manager or head pro. Change the public message and save. The site refreshes in a few seconds.
3. Send a test sale from any browser. Compare the receipt in Golf and [LEMRO Admin → Money](https://lemro.us/admin/#/money). Refund the most recent sale from that tab, or use **Reset test sales** in Golf to clear the shared demo totals and keep the message.

The public page only uses `/demo/preview`, which talks to `/api/v1/website-demo` on LEMRO. No login, payment details, real orders or bank activity. Anyone can view the public message and aggregate simulated totals. The private receipt token stays in that browser tab. Do not put customer data or secrets in the message.

## Advanced checks

Select **Advanced API tests** in LEMRO Admin for the private diagnostics at `/demo/tools`. These use a separate single-use handoff, 30-minute session and independent practice records. Both the public page and the private tools leave Backco’s home and business routes alone.

From the backend directory run `node --test test/demo.test.js` to check both paths against loopback fixtures.
