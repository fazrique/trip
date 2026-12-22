# Trip

Group trip planner with money, in one file.

- **Plan**: day-by-day itinerary, stops with time and notes.
- **Money**: expenses with who paid and who shared, balances, settle-up with the fewest transfers.
- **Pack**: shared checklist with a starter list.
- **Share link** carries the whole trip; **Copy summary** makes a WhatsApp message.
- Offline, installable (GitHub Pages → Chrome → Install app). Data lives on the phone.

## Export
**Export** (bottom bar) shows a clean one-page view: itinerary, budget estimate, spending + settle-up, pack list. Tap **Save as PDF / Print** → on Android/iOS choose Save as PDF or share; on laptop the print dialog → Save as PDF.

## My trips
☰ (top left) or **My trips** (bottom) opens the list of every trip opened on this phone. **+ New trip** starts another; tap one to switch; ✕ hides it from the list only (the link still works for everyone).

## ✨ Plan it for me
Plan tab → type the trip in one sentence → **Generate itinerary** → preview → **Use this plan** / **Add to existing** / **Add pack list**.
Needs `LLM_API_KEY` on the trip-sync server (see its README; Groq is free).

## Live sync
Every trip gets a code in the link (`…/trip/#xe8hhs2w`). Everyone who opens it sees the same trip and can edit;
changes reach the others within about 4 seconds ("● live" in the header). Needs the `trip-sync` server:

1. Deploy `trip-sync` on Railway (its README), copy the domain.
2. In `index.html` set `const API = "https://your-trip-sync.up.railway.app"`.
3. Push the page. Done. With `API = ""` the page still works, sharing by full-state link only.

No accounts: whoever has the link has the trip. Don't post trip links publicly.

## Next ideas
- Live sync + each person adds their own expenses
- Attach bookings (PDF/photo) to a stop
- Budget per day and a "spent so far" bar
- Export the plan as a PDF
