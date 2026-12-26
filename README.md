# Clue Log

Keep track of clues, and how they connect, in puzzle games like Blue Prince.

Use it at **https://coderkearns.github.io/cluelog/**

- **Clues** have a title and, if you want them, details, images, topics, where you learned it, links to other clues, and a "used" checkbox. Add images from files or paste a screenshot.
- **Links** go both ways. Pick clues under "Linked clues", or type `[[` in the details to link one by title. Renaming a clue updates those links.
- **Clues view** shows each clue as a room. The wall colour is its first topic, and each doorway is a linked clue.
- **Bulletin board** strings together clues that are linked, share a topic, or were learned at the same place. Tick which of those to show. Search filters apply here too, and clicking a topic or location label filters by it. Drag to move, scroll or pinch to zoom.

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

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `/` | Focus search |
| `N` | Add a clue |
| `E` | Edit the open clue |
| `1` / `2` | Show Clues / Bulletin board |
| `Ctrl+Enter` / `Cmd+Enter` | Save a clue while editing |

Letter, number, and slash shortcuts do not trigger while typing in a field.

## Your data

Clues and images are stored in this browser with IndexedDB. Nothing is uploaded, and nothing syncs between devices. Clearing the site's data deletes your clues, so use **Save backup** now and then. **Load backup** adds the clues in the file and keeps the ones you already have.

## Editing a backup with an agent

`tools/clue.js` reads and edits a backup file from the command line. It needs [Bun](https://bun.sh).

1. Choose **Save backup** and move the file into this folder. Git ignores it.
2. Tell your agent to run `tools/clue.js skill`, then what you want done.
3. Choose **Load backup** and pick the same file. Clues deleted with the tool are deleted here too, after you confirm.

To start from scratch instead, skip step 1: `tools/clue.js new` makes an empty `clue-log-new.json`. Loading it adds its clues to the ones you have.

Loading replaces any clue you changed in the app since saving the backup. The first edit keeps the original file as `.bak`.

## Development

Plain HTML, CSS and JavaScript modules with no build step.

```sh
python3 -m http.server 4173   # then open http://localhost:4173
bun test
```

Pushing to `main` deploys to GitHub Pages.
