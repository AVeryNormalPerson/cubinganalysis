# Cubing Stats Explorer

A lightweight, client-side web app for exploring Rubik's Cube timer exports. Drop a JSON file exported from your timer (such as the example you provided) to view high-level statistics and a session breakdown.

## Features

- Drag-and-drop uploader that never leaves your browser.
- Automatically parses session metadata and solve history.
- Highlights five key metrics:
  - Total solves (valid vs. DNF)
  - Overall average time
  - Fastest single solve
  - Best WCA-style average of 5
  - Longest session by solve count
- Session table with per-session averages, best singles, and last activity timestamps.

## Getting started

1. Open `index.html` in a modern browser.
2. Drag a JSON export onto the drop zone (or click to browse).
3. Review your statistics and per-session summary instantly.

No build step or server is required—the entire experience runs locally in the browser.
