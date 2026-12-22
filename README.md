# Emily's Charades!

A charades game for your phone. Hold it in landscape, let your friends act out or describe
the word, and get through as many as you can before the time runs out.
It is a web app: it installs like a normal app and works offline.

Play it at <https://ecoles2718.github.io/CharadesGame/>

## Install on Android

1. Open the link above in Chrome.
2. Open the Chrome menu (the three dots).
3. Tap **Install app** or **Add to Home screen**.

Open it once while you are online, so it can save everything for offline play.

## How to play

1. Pick a deck and a time (30, 60 or 90 seconds), then tap **Start Game**.
2. Hold the phone upright in landscape.
3. **Correct:** tilt the screen down, or tap the bottom half.
4. **Skip:** tilt the screen up, or tap the top half.

The screen flashes and the phone buzzes when a word is counted. The score screen lists every word from the round.
High scores are kept for each deck and time.

Words you have seen do not come back until you reset them.

## Add a deck

1. Put a UTF-8 text file in `decks/`, one word or phrase per line, for example `decks/animals.txt`.
   A line is either `Name` or `Name | small text`, for example
   `Hermione Granger | Harry Potter · Emma Watson`. The first ` | ` splits it: the name is
   what is guessed, and the small text is shown under it. Names must be unique in a deck.
2. Add an entry to `decks/index.json` (the menu shows decks in this order):
   `{"id": "animals", "name": "Animals", "file": "animals.txt"}`
3. Add `'decks/animals.txt'` to the `FILES` list in `sw.js`, so it works offline.

To change the words in a deck, edit its file. Words you have seen are remembered by name,
so a renamed word counts as new.

## Run it on a computer

    python3 -m http.server

Then open <http://localhost:8000/>.

## Run the tests

    node --test
