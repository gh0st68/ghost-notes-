# Ghost Notes 👻

A beautiful, fast, **Apple Notes-style** notes app for Linux. Dark mode, frameless
rounded window, signature yellow accent, rich text with checklists, folders, search,
and pinning — everything stored locally and privately on your machine.

![Ghost Notes](assets/screenshot.png)

## Features

- **Three-pane layout** — folders · note list · editor, just like Notes.app
- **Rich text editing** — titles, headings, bold/italic/underline/strikethrough,
  bulleted & numbered lists, monospaced blocks, and **interactive checklists**
  (click the circle to check items off)
- **Folders** — organize notes, with live counts; right-click to rename/delete,
  and move notes between folders
- **Pinned notes** — keep important notes at the top
- **Instant search** across every note's title and body
- **Auto-save** — debounced, atomic writes; nothing to press
- **Frameless, rounded window** with macOS-style traffic lights and translucency
- **Local & private** — data lives in a single JSON file in your user data dir;
  no cloud, no telemetry

## Run

```bash
cd nota
npm install      # first time only — downloads Electron
npm start
```

## Keyboard shortcuts

| Shortcut            | Action            |
|---------------------|-------------------|
| `Ctrl+N`            | New note          |
| `Ctrl+F`            | Focus search      |
| `Ctrl+B / I / U`    | Bold / Italic / Underline |
| `Ctrl+Shift+L`      | Toggle checklist  |
| `Ctrl/Cmd + click`  | Open a link       |

## Where is my data?

A single JSON file:

```
~/.config/Ghost Notes/ghost-notes-db.json
```

(Notes from earlier "Nota" builds are read forward automatically.)

It's written atomically (temp file + rename), so a crash mid-save can't corrupt it.
Back it up or sync it however you like.

## Tech

Plain Electron — no build step, no framework. `src/main.js` (main process +
persistence), `src/preload.js` (secure context-bridge API), and
`src/renderer/` (the UI: `index.html`, `styles.css`, `app.js`).
`contextIsolation` is on and `nodeIntegration` is off.

## About

Written by **gh0st**.

Visit us: **[twistednet.org](https://twistednet.org)** · IRC: **irc.twistednet.org** — channels **#dev** and **#twisted**.

## License

MIT
