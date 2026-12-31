# Emily's Charades!

A charades game for your phone. Hold it in landscape, let your friends act out or describe
the word, and get through as many as you can before the time runs out.
It is a web app: it installs like a normal app and works offline.

Play it at <https://ecoles2718.github.io/CharadesGame/>

## Features

**Playing a round**

- Rounds of 30, 60 or 90 seconds, after a 3-2-1-Go! countdown.
- Tilt the phone or tap the screen to mark a word correct or skip it. The arrow keys work on a computer.
- One tilt counts once: the phone has to come back upright before the next one. If it isn't upright, the
  game shows a reminder.
- A green flash for correct and an orange one for skip, each with its own sound and buzz.
- Ticking and a highlighted timer for the last 5 seconds.
- The word is shown as big as will fit, with small text under it in some decks, such as the film and actor.
- Picture cards: the picture fills the screen as far as it can, with the answer beside or under it. A picture that
  can't be loaded gives a normal word card.
- Pause with the button or Android's back button. The game also pauses itself if you leave the app.
- The screen stays awake, full screen and sideways during a round, where the phone allows it.

**After a round**

- Your score, and a recap of every word marked Correct, Skipped or Time ran out, with small pictures.
- Tap a word in the recap to fix a wrong mark. The score and high scores follow at once.
- **Play Again** starts another round with the same deck and time.
- A high score for each deck and time, plus your best ever score.

**Match for two players**

- Take turns, 1, 2, 3 or 5 each, with your names, a running score and a winner at the end.
- A word shown in a match does not come up again in it, unless the words run out.
- Close the game whenever you like: **Continue match** on the main menu picks it up again.
- **Rematch** plays again with the other player starting.

**Decks**

- Tap the deck on the main menu to choose another: the decks are in groups, and each says how many words are left.
  **Surprise me** picks a random one that you have not finished.
- 66 decks:
  - **Your originals** and **Claude versions**: Characters, D&D, Harder Science, Movies, Science, TV Shows,
    Video Game Characters and Video Games, each with a bigger "Claude" version.
    **Claude Movies with Directors** has the films of Claude Movies with the director under each title.
  - **Claude: Easy**, **Medium** and **Hard**: every Claude deck split by difficulty. Some words are in two of them.
  - **Pictures**: Movie Scenes, Video Game Scenes, Emoji Movies, Book Covers, Silly Scenes, Flags and Famous Art.
  - **New ways to play**: Act It Out, Do It Like..., Don't Say It, Sounds Only, Hum It and Movie Quotes.
  - **New topics**: Animals, Food & Drink, Music Stars, Famous People, Animated Films, Myths & Monsters,
    Heroes & Villains, Places, Jobs, Board Games & Toys, Around the House and Christmas.
- A deck with its own rule of play shows it under the deck menu, and before each turn of a match.
- Words marked Correct do not come back, even after closing the game, until you reset them. When you finish a
  deck, the game offers to reset just that one.
- **Mix decks**, above the decks, plays two or more decks as one. Each deck comes up equally often,
  a word that is in several decks comes up once, and each mix has its own high scores.
- In a mix, each card says which deck it is from and, if the decks are played differently, how to play it.
- Skipped words, and the one showing when the time runs out, come up again in a later round.
- A word guessed in a deck does not come up in its matching ones either, such as Movies, Claude Movies,
  Claude Movies with Directors and Claude Movies (Easy).
- Claude Movies, with or without directors, can show [IMDb ratings](#film-ratings-in-claude-movies) kept only on your phone.
- **Edit decks** on the main menu: make your own decks, and add or remove words in any deck. Removed words can be put back.
  These changes stay on that phone, unless you share a deck.
- **Share a deck** that you made, with its photos: open it in **Edit decks** and tap **Share**. On the other phone, save
  the file and choose **Add shared deck** in **Edit decks**. It is always added as a new deck, and changes nothing else.
- **Your own photos**: give any word that you added a photo from the gallery or the camera. Choose several at once to
  name them one after the other. Photos are made smaller, and [stay on the phone](#where-photos-are-kept)
  unless you share the deck.
- The built-in decks are plain text files, so you can also [add one to the game itself](#add-a-deck).

**The app**

- Installs from a link, works offline, and updates itself when you are online, but never during a round. The pictures (about 11 MB) are
  fetched in the background after the first visit; with data saving on, only when they are played.
- Dark mode switch on the main menu. Until you use it, the game follows the phone's setting.
- Remembers your last deck and time.
- No account and no ads. Scores, names, seen words, your own decks and your photos stay on your phone, so clearing the browser's data for the game erases them.

## Install on Android

1. Open the link above in Chrome.
2. Open the Chrome menu (the three dots).
3. Tap **Install app** or **Add to Home screen**.

Open it once while you are online, so it can save everything for offline play. The pictures take a minute or so longer.

## How to play

1. Pick a deck and a time (30, 60 or 90 seconds), then tap **Start Game**.
2. Hold the phone upright in landscape.
3. **Correct:** tilt the screen down, or tap the bottom half.
4. **Skip:** tilt the screen up, or tap the top half.

## Add a deck

This adds a deck for everyone. For one on your phone only, use **Edit decks** in the game.

1. Put a UTF-8 text file in `decks/`, one word or phrase per line, for example `decks/animals.txt`.
   A line is either `Name` or `Name | small text`, for example
   `Hermione Granger | Harry Potter · Emma Watson`. The first ` | ` splits it: the name is
   what is guessed, and the small text is shown under it. Names must be unique in a deck.
2. Add an entry to `decks/index.json` (the menu shows decks in this order):
   `{"id": "animals", "name": "Animals", "file": "animals.txt", "group": "New topics"}`. An id can't be `mix` or
   start with `own-`.
   - `group` is the heading that the deck is under in the menu. A new name makes a new group.
   - `how` is optional: how to play this deck, in one sentence of at most 90 characters.
   - `tag` is optional: the same in two to five words, for the cards in a mix.
   - `level` is optional, see below.
   - `pictures` is optional: a folder in `pictures/`, see below.
3. Add `'decks/animals.txt'` to the `FILES` list in `sw.js`, so it works offline.
4. Run `node tools/update-version.mjs`.

**Run that tool after every change to the game**, and commit what it writes: phones only fetch a new version when
`sw.js` has a new hash in it. It needs only Node, and the tests fail if you forget it.

To change the words in a deck, edit its file. Words you have seen are remembered by name,
so a renamed word counts as new. The decks `animals`, `claude-animals` and `claude-animals-easy`, `-medium` and `-hard`
are a family: a word seen in one counts as seen in all of them.

### Easy, medium and hard

A deck with `"file": "claude-movies.txt", "level": "easy"` has some of the words in that file. Which ones is in
`decks/levels/claude-movies.txt`, with a line for every word of the deck in the same order, such as `Jaws | easy`,
or `Alien | easy medium` for a word that is in two levels. After changing a word in a Claude deck, change it there too, and
a film of Claude Movies also in `decks/claude-movies-directors.txt`.

### Pictures for a deck

With `"pictures": "flags"` in its entry, every card of the deck has a picture `pictures/flags/<name>.webp`. That name
is the one on the card in lower case, without accents and apostrophes, and with a `-` for everything else that is not
a letter or a number: `Côte d'Ivoire` is `cote-divoire.webp`.

- Use WebP files of at most 960 × 640 pixels and 90 KB; 15 to 40 KB is usual.
- After every change in `pictures/`, run `node tools/update-version.mjs` too. It also writes
  `pictures/list.json`, by which phones notice which pictures are new or changed, and fetch only those.
  Pictures do not go in `FILES` in `sw.js`.
- The tests check that every card has its picture and that the list is up to date.

This repo and the game are public, so use only your own drawings and pictures with a free licence, and credit them in
`pictures/CREDITS.md`. **Never add real film stills, posters, book or game covers, logos or character art.** On your own
phone you can use them: add them as photos in **Edit decks**.

## Where photos are kept

Photos added in **Edit decks** are made smaller on the phone (at most 1280 pixels), which also takes out the place and
time that a camera adds. They are kept in the browser's IndexedDB, in the database `emilys-charades-photos`, and are not
sent anywhere, so they are not on your other phones either. Only the file that **Share** makes has a copy of them. A photo belongs to its word: deleting the word or the deck
deletes it, and Undo brings it back. If a photo is missing, the card shows only the word.

## Files of shared decks

**Share** makes `<deck name>.charades.txt`. It is JSON, but Chrome does not share files that end in `.json`:

`{"app": "emilys-charades", "version": 1, "deck": {"name": "Pets", "cards": [{"name": "Rex", "detail": "Our dog", "photo": "data:image/webp;base64,..."}]}}`

`detail` and `photo` are optional. A file can have 2000 words and be 48 MB; photos that do not fit are left out, and the
game says so. The game checks everything in a file and makes the photos again before it adds a deck: see `js/deck-file.js`.

## Film ratings in Claude Movies

Claude Movies, its level decks and Claude Movies with Directors can show IMDb ratings, but these are for
personal use only and must not be published, so they are **never in this repo**, not even in the tests.
A private link loads them once, and they are then kept on that phone only:

`<app address>#ratings=<date>.<check>.<digits>`

- `date` is `YYYYMMDD`.
- `check` is the FNV-1a 32-bit hash (8 lower-case hex digits) of the film names, joined with line breaks, in UTF-8.
- `digits` has two digits for each film, in the order of `decks/claude-movies.txt`: `88` is 8.8 and `00` is no rating.

The part after `#` is not sent to the server. Opening a new link replaces the old ratings. If a film is added,
removed, renamed or moved, old links stop working and a new one is needed; ratings already on the phone stay.

## Run it on a computer

    python3 -m http.server

Then open <http://localhost:8000/>.

## Run the tests

    node --test

and, in a real browser, if you have [Playwright](https://playwright.dev) installed:

    node tests/browser/smoke.mjs

GitHub runs both on every push and pull request.
