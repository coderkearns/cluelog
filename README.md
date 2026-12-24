# Clue Log

Keep track of clues, and how they connect, in puzzle games like Blue Prince.

Use it at **https://coderkearns.github.io/cluelog/**

- **Clues** have a title and, if you want them, details, images, topics, where you learned it, links to other clues, and a "used" checkbox. Add images from files or paste a screenshot.
- **Links** go both ways. Pick clues under "Linked clues", or type `[[` in the details to link one by title. Renaming a clue updates those links.
- **Clues view** shows each clue as a room. The wall colour is its first topic, and each doorway is a linked clue.
- **Map view** shows how clues connect. Drag to move, scroll or pinch to zoom.

## Search

Plain words search the title, details, topics and location. Every term must match.

| Filter | Finds clues |
| --- | --- |
| `topic:paint` | with a topic containing "paint" |
| `topic:"paintings"` | with exactly that topic |
| `location:"Mail Room"` | learned at that place |
| `link:safe` | linked to a clue with "safe" in its title |
| `used:no` | you have not used yet (or `used:yes`) |
| `title:` / `text:` | with words in the title or details |

**Add clue** starts the new clue with the filters you have set, such as its topics and location. Plain words are not copied.

## Your data

Clues and images are stored in this browser with IndexedDB. Nothing is uploaded, and nothing syncs between devices. Clearing the site's data deletes your clues, so use **Save backup** now and then. **Load backup** adds the clues in the file and keeps the ones you already have.

## Development

Plain HTML, CSS and JavaScript modules with no build step.

```sh
python3 -m http.server 4173   # then open http://localhost:4173
bun test
```

Pushing to `main` deploys to GitHub Pages.
