# Clue Log

A small field notebook for puzzle-game clues. Add notes, topics, locations, images, completion state, and links; search with combined filters; explore linked notes on the clue map.

## Run locally

Open `index.html` in a modern browser. No build step or server needed. Run tests with `bun test`.

## Search

Plain words search titles, details, locations, and topics. Add `topic:`, `location:`, `title:`, or `used:true` / `used:false` filters. Filters combine. Quote values with spaces, such as `topic:"Blue Prince" location:"West Gallery"`.

## Data

Clues and notebook name stay in this browser's local storage. Use **Export** for a JSON backup; **Import** replaces the current notebook after confirmation. Data does not sync between browsers or devices. Images are stored as data URLs, so large images can use browser storage quickly.

## GitHub Pages

The `main` branch deploys the static app through `.github/workflows/pages.yml`. Enable GitHub Actions as the Pages source in repository settings if it is not already enabled.
