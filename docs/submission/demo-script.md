# Demo video script (3 minutes or less)

Record in Chrome on the live link (or `docker compose up` with a key), with headphones on. Make the window tall so the kiosk fills it. QuickTime (File → New Screen Recording) or OBS both work; record the microphone and the system sound so the kiosk's voice is in the video. Upload to YouTube as **Unlisted**.

Have ready: the specimen card (`scripts/fixtures/specimen-card.jpg`) on screen or printed, and the blank Form 1 PDF (`server/data/forms/aadhaar-form-1.pdf`) for the admin part.

| Time | Show | Say (voice-over) or do |
|---|---|---|
| 0:00–0:15 | Welcome screen | "At an Aadhaar centre, many people can't fill the form themselves: elderly people, people who can't read, migrants. They wait, or pay an agent. FormSaathi lets them fill it by talking." |
| 0:15–0:25 | Tap **Start** | The kiosk greets in Punjabi (the branch's language). |
| 0:25–0:40 | Speak Hindi: "मुझे आधार में पता बदलवाना है" | She switches to Hindi and stays in it. She asks if you have a document for the new address. Say "नहीं" → she picks the **Certificate** form and asks "update or new?". |
| 0:40–1:00 | Scan | She asks you to place the card. In the scanner window tap **Upload image**, pick the specimen card. Name, date of birth and Aadhaar (masked) appear. Say "हाँ, सही है". |
| 1:00–1:35 | Questions | Answer father's/husband's name, house number "24", street, landmark, area, city. Say a **5-digit PIN** on purpose: she asks again (never guesses). Give the right 6-digit PIN: post office, district and state fill themselves. Point at the form preview filling in BLOCK LETTERS. |
| 1:35–2:05 | Read-back | She reads part by part, names letter by letter, numbers digit by digit. Say "मकान नंबर 42 है, 24 नहीं". Only that row changes and turns orange. Say "हाँ, सब सही है". |
| 2:05–2:25 | Print | Say "प्रिंट कर दो". The filled PDF opens on the official UIDAI layout. Show the paper steps (photo, signature, certifier stamp, submit within 3 months). The screen wipes itself and returns to Welcome. |
| 2:25–2:50 | Admin (`/admin`, PIN) | Drop the blank Form 1 PDF. "It finds every box in the PDF, and Gemini works out what each field means and how to ask for it in Punjabi, Hindi and English." Open the review: boxes outlined on the form. Tap **Test print**. |
| 2:50–3:00 | Welcome screen | "Gemini Live for the conversation, Gemini Flash to read the card and the forms, Cloud Run to host it. No audio or card images are stored; every visit is wiped." |

## If something goes wrong while recording

- She stops mid-sentence: the room is loud or the speakers echo. Use headphones.
- Language drifts: answer with a full sentence ("मुझे हिंदी में बात करनी है").
- Call staff: saying "मदद" shows the staff banner. That's fine to include as a feature.
