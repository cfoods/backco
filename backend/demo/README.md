# The test website

`backco.us/demo` is the website for the test course in LEMRO. It shows the course's prices, hours, phone and notices, books test tee times, and tests every kind of sale the golf program makes: **Test everything** runs them all, and each one also has its own button. The sales are real receipts in the test course’s golf program. Everything else on Backco is left alone.

1. In the LEMRO admin open **Project X** and pick this website and its golf course.
2. Put that website's target and key in the backend `.env` as `LEMRO_WEBSITE_TARGET` and `LEMRO_WEBSITE_KEY`, then restart the backend.
3. Open `backco.us/demo`.

The key stays on the server. It works for whichever course the key belongs to, and it won't book or sell unless LEMRO says the website is the test one.

Run the checks from `backend` with `node --test test/demo.test.js`.
