# chat_app

Chat App created with Node.js, Express and Socket.io

1. Clone this repo
2. Run `npm install`
3. Run `npm start`

## Français — 12-week sprint (phone app)

A mission-based French trainer in [`docs/`](docs/). It is a static, installable web app (PWA) with no build step and no dependencies. Progress is stored on the device.

- **Today**: the daily routine (10/15/15/10/5 min, or a 15-minute busy-day version) with timers, a daily debrief, weekly checks and a tutor-day banner.
- **Review**: spaced repetition on about 150 phrases, unlocked block by block. Each phrase is practised both ways: understand it from audio, then produce it from English. Optional speech-recognition check.
- **Missions**: 10 spoken role-plays covering the five missions plus a photo/OSINT strand. Details change on every run, and an unexpected twist is usually added. Hints come in two stages: a small hint, then the full answer.
- **Listen**: 7 dialogues worked through the 6-step loop (blind listen → read → follow → shadow → record → respond).
- **Plan**: the 12-week blocks, the grammar sequence, and the tutor brief.
- **Log**: debriefs, recurring mistakes, your own phrases, settings and backup.

### Getting it on your phone
- **GitHub Pages**: Settings → Pages → deploy from branch, folder `/docs`. Then open the URL on your phone and choose *Add to Home Screen*.
- **Local**: `npm start`, then open `http://<your-computer-ip>:3000/french/` on your phone. The microphone needs HTTPS (or localhost), so recording and speech checks only work via Pages or another HTTPS host.

For the best audio, install a good French voice. On iPhone: Settings → Accessibility → Spoken Content → Voices → French. On Android: Google Text-to-speech → French.
