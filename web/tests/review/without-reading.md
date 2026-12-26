# Check without reading (V-19)

This is an empty form. Two people do the check: **one who did not build the app** and tries it, and
**one who leads** and writes down what happens. To use it, copy it to a place outside the project,
fill in the copy, and keep the copy there. Write no name of a person, no address and no code into
this file.

The check asks whether every screen for young children can be used with all words hidden
(rule WR-A1), and whether an older child gets along with the few words it sees (rule WR-A2).

## For the one who leads

Start the app in a terminal, in the folder `web` of the project:

1. `npm ci --ignore-scripts` (only the first time)
2. `npm run build`
3. `npm run review -- --no-words`. To use a tablet, add
   `--address <the address of this computer in your network>`. With `--address` everybody in the
   network can open the app, so use it only for the time of the check.

All words on the screen are hidden then. Pictures, numbers, the ages, the signs of dots and the
characters of a code stay. The terminal shows the address and three players with a code each. A code
works once. In the terminal, type `c` and press Enter for new codes. Type `e` and press Enter to
make the server refuse every call, and again to end that. Press Ctrl+C to end; all players and codes
of this start are removed.

- **Do not explain, do not point, do not read anything aloud and do not name a button.** Say what
  you want in your own words, as in the column "Ask".
- Do the steps in this order. Each one starts where the one before ended.
- If the person cannot go on for half a minute, write down where. Then help only as much as needed
  to reach the next step.
- The two language buttons show no words with this style. The app tells the two languages apart by
  their names, so this is not a fault of this check.
- Steps 10 to 17 need something to be prepared. Do that out of sight of the person. Steps 12 to 17
  are done on the laptop. Most of them need a line typed into the browser: open the developer tools
  (key F12), choose "Console", paste the line and press Enter. Chrome asks you to type "allow
  pasting" the first time. After a step with a typed line, close the developer tools.

## The steps

Open the address in a normal window that has never opened it. Start a stopwatch when the page shows.

| #   | Screens              | Ask                                                                                                                                                     | What should happen                                                                                                                                                                          | Found without help? (yes or no) | Where the person stopped |
| --- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------ |
| 1   | First visit          | "You want to play. Start."                                                                                                                              | The person taps the large Play button. Two choices show, with "6–9" and "9–12".                                                                                                             |                                 |                          |
| 2   | Choosing the group   | "You are 7 years old. Choose your game."                                                                                                                | The person taps "6–9". The level map shows. **Stop the watch: time from opening to the map (goal: under one minute):**                                                                      |                                 |                          |
| 3   | Level map and level  | "Which game can you play now? Open it. Then come back."                                                                                                 | The person taps level 1. A screen with its number shows. The person finds the back arrow.                                                                                                   |                                 |                          |
| 4   | A locked level       | "Try to play level 5." Then: "What happened?"                                                                                                           | A lock picture shows in a message and nothing opens. The person says that the level cannot be played yet.                                                                                   |                                 |                          |
| 5   | Picking a player     | "Your friend wants to play now, as a new player." Then: "Now you again. Open your own game."                                                            | The person taps the house, then "new player". Later the person finds the own card by its animal or its sign of dots.                                                                        |                                 |                          |
| 6   | Entering a code      | Give the person the code of the first player in the terminal, written on paper. "A friend's game is on this paper. Open it here."                       | The person goes to the start screen, taps "enter a code", taps the six characters and then send. The friend's game opens.                                                                   |                                 |                          |
| 7   | A full browser       | First tap "new player" yourself until there are four cards. "Add one more player." Then: "What happened? What can you do?"                              | A screen says with pictures that all places are taken and a player must be deleted first. The person finds the back arrow.                                                                  |                                 |                          |
| 8   | Settings, a new code | "Find the settings of your game. Tomorrow you want to play on another tablet. Get what you need."                                                       | The person finds the settings, taps "show a code", sees that the old code stops working, taps the tick and sees six characters. Ask what the pictures below them mean, then ask to go back. |                                 |                          |
| 9   | Deleting             | "You do not want this player any more. Remove it." Before the last tap: "What will happen?"                                                             | The person finds "delete player", understands that the progress is lost, and confirms with the tick. The start screen shows one card less.                                                  |                                 |                          |
| 10  | An error             | Type `e` in the terminal. "Add a new player." Then open a player with 6–9 and say: "What happened?" Then type `e` again and say: "Try once more."       | A message with a picture says that something went wrong. On the level map there is a button to try again, and it works after the second `e`.                                                |                                 |                          |
| 11  | Wrong code           | Type `c` for new codes and use the one of the first player. "Open this game." Give the code on paper with one wrong character. Then give the right one. | A message with a picture says that the code did not work. The person erases the wrong character, or all of them, and sends the right code.                                                  |                                 |                          |

Now go on with the screens that need something prepared, on the laptop. Before step 12, delete
players in their settings until two cards are left. Each step starts on the start screen. Reload the
page before each step, which ends what a typed line has done to the page.

| #   | Screens                              | Prepare                                                                                                                                                                                                            | Ask                                                         | What should happen                                                                                                                                                                                                      | Found without help? (yes or no) | Where the person stopped |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------ |
| 12  | The browser cannot remember a player | Type the line A below.                                                                                                                                                                                             | "Add a new player." Then: "What happened? What now?"        | A screen says with a picture that no player can be remembered here. The person finds the back arrow.                                                                                                                    |                                 |                          |
| 13  | A player is not saved                | Type the line B below.                                                                                                                                                                                             | "Add a new player." Then: "What happened? What can you do?" | A screen says with a picture that the player is not saved, with a button to try again (a try shows an error picture for now). Then type the line C, and ask to try once more. The player is saved: the two groups show. |                                 |                          |
| 14  | A newer list                         | Type the line D below.                                                                                                                                                                                             | "Add a new player." Then: "What now?"                       | A screen with two buttons: open the page again, or go on. The person picks one, and can then go on.                                                                                                                     |                                 |                          |
| 15  | A player that cannot be read         | Type the line E below, then reload the page.                                                                                                                                                                       | "Is something different here? Find out."                    | A sign on the start screen. A tap shows an explanation, and the person finds the back arrow.                                                                                                                            |                                 |                          |
| 16  | A player that is gone                | Open one player, make a code in its settings and write it down. Open a private window with the same address, enter the code there, and delete the player there. Close the private window and reload the first one. | "What happened to this player? Take the card away."         | The card shows a mark. The person taps it, understands the question and confirms with the tick. The card is gone.                                                                                                       |                                 |                          |
| 17  | A fault inside the app               | Type the line F below. Ask the person to tap a card.                                                                                                                                                               | "What happened? Get back to the start."                     | A screen with a picture of an error and a back arrow. The person gets back to the start screen. Reload the page afterwards.                                                                                             |                                 |                          |

Lines to type into the browser:

```text
// A: nothing can be stored (until the page is reloaded)
Object.defineProperty(window, "localStorage", { get() { throw new DOMException("", "SecurityError"); } });

// B: the list of players cannot be saved
window.kept = Storage.prototype.setItem; Storage.prototype.setItem = function (key, value) { if (key === "stepwise.profiles") { throw new DOMException("", "QuotaExceededError"); } window.kept.call(this, key, value); };

// C: the list can be saved again
Storage.prototype.setItem = window.kept;

// D: the stored list comes from a newer version
localStorage.setItem("stepwise.profiles", localStorage.getItem("stepwise.profiles").replace('"version":1', '"version":2'));

// E: one stored player cannot be read
localStorage.setItem("stepwise.profiles", localStorage.getItem("stepwise.profiles").replace("]}", ',{"id":"zz"}]}'));

// F: the screen with the two groups cannot be drawn (until the page is reloaded)
window.keptMap = Array.prototype.map; Array.prototype.map = function (...given) { if (this.length === 2 && this[0] === "explorer" && this[1] === "builder") { throw new Error("made for the check"); } return window.keptMap.apply(this, given); };
```

Screen reader, if the device has one: with it turned on, each button is still read with its name,
although no word is seen.

## Result

| Question                                              | Answer |
| ----------------------------------------------------- | ------ |
| Time from opening to the map (goal: under one minute) |        |
| Steps done without help                               |        |
| Steps where the person needed help                    |        |
| Device and browser                                    |        |

## Words for the older group (rule WR-A2)

The older group (9–12) may see short words and sentences. Start the app without `--no-words`, choose
"9–12" and ask a person of that age, or a grown-up, about the words below: are they short and clear,
and could you go on without reading them? Every step must also work by its pictures alone. The table
holds the texts as the app had them when this form was written; a changed text of the app has to be
changed here as well.

| Where              | Indonesian                                                                                                                               | English                                                                                                                         | Short and clear? |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Choosing the group | Penjelajah                                                                                                                               | Explorer                                                                                                                        |                  |
| Choosing the group | Pembangun                                                                                                                                | Builder                                                                                                                         |                  |
| Level map          | Pengaturan                                                                                                                               | Settings                                                                                                                        |                  |
| Level map          | Level ini masih terkunci. Mainkan dulu level yang terbuka, ya.                                                                           | This level is still locked. Play an open level first.                                                                           |                  |
| Level map          | Belum ada level                                                                                                                          | No levels yet                                                                                                                   |                  |
| Level map          | Ups, ada yang tidak beres. Kamu bisa mencoba lagi.                                                                                       | Oops, something went wrong. You can try again.                                                                                  |                  |
| Level map          | Coba lagi                                                                                                                                | Try again                                                                                                                       |                  |
| Settings           | Tampilkan kode                                                                                                                           | Show a code                                                                                                                     |                  |
| Settings           | Masukkan kode                                                                                                                            | Enter a code                                                                                                                    |                  |
| Settings           | Hapus pemain                                                                                                                             | Delete player                                                                                                                   |                  |
| Settings           | Pilihan bahasa belum tersimpan. Kamu bisa mencoba lagi.                                                                                  | The language is not saved yet. You can try again.                                                                               |                  |
| Settings           | Kode baru sudah dibuat, tetapi tidak sempat ditampilkan. Kode lama tidak berlaku lagi. Kamu bisa membuat kode lain.                      | A new code was made, but it was not shown. The old code no longer works. You can make another one.                              |                  |
| Settings           | Kode tidak bisa ditampilkan. Kode lama mungkin tidak berlaku lagi. Kamu bisa membuat kode baru.                                          | No code can be shown. The old code may no longer work. You can make a new one.                                                  |                  |
| Show a code        | Kalau kode baru dibuat, kode lama tidak berlaku lagi. Buat kode baru?                                                                    | When a new code is made, the old code stops working. Make a new code?                                                           |                  |
| Show a code        | Ya                                                                                                                                       | Yes                                                                                                                             |                  |
| Show a code        | Tulis kodenya                                                                                                                            | Write the code down                                                                                                             |                  |
| Show a code        | Hanya bisa dipakai satu kali                                                                                                             | Works only once                                                                                                                 |                  |
| Delete a player    | Semua kemajuan pemain ini akan hilang dan tidak bisa kembali. Hapus pemain ini?                                                          | All progress of this player will be lost and cannot come back. Delete this player?                                              |                  |
| Delete a player    | Pemain ini belum dihapus. Kamu bisa mencoba lagi.                                                                                        | This player is not deleted yet. You can try again.                                                                              |                  |
| Delete a player    | Belum tahu apakah pemain ini sudah dihapus. Kamu bisa mencoba lagi.                                                                      | We do not know if this player has been deleted. You can try again.                                                              |                  |
| Enter a code       | Hapus yang terakhir                                                                                                                      | Erase the last one                                                                                                              |                  |
| Enter a code       | Kirim                                                                                                                                    | Send                                                                                                                            |                  |
| Enter a code       | Kode ini tidak berhasil. Periksa kodenya, lalu coba lagi.                                                                                | This code did not work. Check the code and try again.                                                                           |                  |
| Enter a code       | Tunggu sebentar, ya. Nanti kamu bisa mencoba lagi.                                                                                       | Please wait a little. Then you can try again.                                                                                   |                  |
| Enter a code       | Kode belum bisa diperiksa sekarang. Coba lagi nanti, ya.                                                                                 | Codes cannot be checked right now. Please try again later.                                                                      |                  |
| Enter a code       | Belum tahu apakah kode ini sudah terpakai. Kamu boleh mengirimnya lagi. Kode baru juga bisa dibuat di perangkat yang pertama.            | We do not know if this code has been used. You can send it again. You can also make a new code on your first device.            |                  |
| Start screen       | Main                                                                                                                                     | Play                                                                                                                            |                  |
| Start screen       | Pemain baru                                                                                                                              | New player                                                                                                                      |                  |
| Start screen       | Ada pemain yang tidak terbaca                                                                                                            | Some players cannot be read                                                                                                     |                  |
| Start screen       | Pemain tidak ditemukan                                                                                                                   | Player not found                                                                                                                |                  |
| Start screen       | Belum tersimpan                                                                                                                          | Not saved yet                                                                                                                   |                  |
| Start screen       | Belum bisa ditampilkan                                                                                                                   | Cannot be shown right now                                                                                                       |                  |
| Start screen       | Pemain sudah dihapus, tetapi kartunya masih di sini                                                                                      | The player is deleted, but the card is still here                                                                               |                  |
| Taking a card away | Pemain ini tidak ditemukan. Kalau kartunya disingkirkan, kartu ini tidak bisa kembali. Singkirkan kartunya?                              | This player cannot be found. If you take the card away, it cannot come back. Take the card away?                                |                  |
| Taking a card away | Pemain ini sudah dihapus, tetapi kartunya masih di sini. Kalau kartunya disingkirkan, kartu ini tidak bisa kembali. Singkirkan kartunya? | This player is deleted, but the card is still here. If you take the card away, it cannot come back. Take the card away?         |                  |
| Taking a card away | Singkirkan kartu                                                                                                                         | Take the card away                                                                                                              |                  |
| Explanations       | Semua tempat sudah terisi. Untuk menambah pemain, hapus dulu satu pemain: pilih pemainnya, lalu buka Pengaturan.                         | All places are taken. To add a player, delete one first: pick that player, then open Settings.                                  |                  |
| Explanations       | Pemain tidak bisa diingat di sini, jadi belum ada pemain yang ditambahkan. Minta tolong orang dewasa, ya.                                | Players cannot be remembered here, so no player was added. Please ask a grown-up for help.                                      |                  |
| Explanations       | Ada pemain yang tidak terbaca, jadi mungkin tidak muncul di sini. Minta tolong orang dewasa, ya.                                         | Some players cannot be read, so they may be missing here. Please ask a grown-up for help.                                       |                  |
| Explanations       | Pemain ini belum tersimpan. Kamu tetap bisa main, tetapi pemain ini hilang kalau halaman ini ditutup. Coba simpan lagi, ya.              | This player is not saved yet. You can still play, but the player is gone when this page is closed. Please try to save it again. |                  |
| Explanations       | Stepwise sudah diperbarui. Buka lagi halaman ini dulu, ya. Kamu juga bisa melanjutkan di sini.                                           | Stepwise has been updated. Please open this page again first. You can also go on here.                                          |                  |
| Explanations       | Stepwise sudah diperbarui, dan ada pemain yang belum tersimpan. Lanjutkan di sini untuk menyimpannya.                                    | Stepwise has been updated, and a player is not saved yet. Go on here to save it.                                                |                  |
| Explanations       | Pemain ini belum tersimpan, karena Stepwise sudah diperbarui. Pemain ini hilang kalau halaman ini ditutup. Lanjutkan untuk menyimpannya. | This player is not saved yet, because Stepwise has been updated. The player is gone when this page is closed. Go on to save it. |                  |
| Explanations       | Buka lagi halaman ini                                                                                                                    | Open this page again                                                                                                            |                  |
| Explanations       | Lanjutkan                                                                                                                                | Go on                                                                                                                           |                  |
