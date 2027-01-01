# Check on real devices (task 04 V-18, task 05 V-19)

This is an empty form for a person. To use it, copy it to a place outside the project, fill in the
copy, and keep the copy there. Write no name of a person, no address and no code into this file.

The check asks whether the app works on a laptop (Chrome, Firefox and Safari) and on a 10-inch
tablet with touch, both ways round. Steps 1 to 11 are the start screen, the players and the map.
Steps 12 to 20 play levels.

## What you need

- The computer that runs the app, with Node and Go as the project asks for them, Google Chrome and
  Firefox.
- Safari, on a Mac.
- A tablet of about 10 inches, with touch.
- The Mac and the tablet in the same network as the computer that runs the app.
- Paper and a pen, to write down a code.

## Start and end the app

In a terminal, in the folder `web` of the project:

1. `npm ci --ignore-scripts` (only the first time)
2. `npm run build`
3. Then one of these two:
   - to check on the same computer: `npm run review`
   - to check from the tablet or a second computer:
     `npm run review -- --address <the address of this computer in your network>`. You find that
     address in the network settings of the computer.

The terminal then shows the address to open in the browser, and three players with a code each.
Keep the terminal where you can see it.

- **A code works once.** For new codes, type `c` in the terminal and press Enter.
- **To end,** press Ctrl+C. All players and codes of this start are removed.
- Each start makes an empty server with three new players, at another address. So a browser starts
  as on a first visit. To keep the same address over several starts, add `--port` and a number.

**Warning:** with `--address`, everybody in your network can open the app. Use it only for the time
of the check. All devices share one set of limits: 60 new players and 30 tries of a code at once,
then only a few each minute. If the app asks you to wait, wait, or end and start again.

If a device cannot open the address: it must be in the same network, the address must begin with
`http://` and not `https://`, and the firewall of the computer may have to allow the port.

## With and without a secure connection

- The computer that runs the app, opening the address that the terminal shows when the app was
  started without `--address`, counts as a secure connection. The browser gives the app "Web Locks"
  there, which order the writing of two tabs.
- **Every device that opens a network address by plain HTTP has no secure connection, and so no Web
  Locks.** That is so for all steps on the tablet and on a second computer, the Mac with Safari
  included.

All steps below should work in both cases. Write in the table below how each device opened the app.

## The devices

| Device          | Browser and version | Opened on this computer or by the network |
| --------------- | ------------------- | ----------------------------------------- |
| Laptop, Chrome  |                     |                                           |
| Laptop, Firefox |                     |                                           |
| Laptop, Safari  |                     |                                           |
| Tablet          |                     |                                           |

## The steps

Do them in this order on each device. The words on the screen are Indonesian at the start. The
English names are given here; use the pictures.

### 1. First visit

| Do                                                                              | You should see                                                                                                    |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Open the address in the terminal. Use a normal window that has never opened it. | A large Play button, a button "enter a code", and a switch with "Bahasa Indonesia" and "English". No player card. |
| Reload the page.                                                                | The same. The terminal shows no line that begins with `sent:`.                                                    |

### 2. Play and the pathway

| Do                    | You should see                                                                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tap Play.             | Two choices with pictures, one with "6–9" and one with "9–12". At the top a back arrow, and the new player: an animal, a name and a sign of dots. The terminal shows `sent: POST /api/v1/players` once. |
| Tap the choice "6–9". | The level map: 15 numbered levels. Level 1 is open, the others are locked. A settings button at the bottom right. At the top a back arrow, a house and the player.                                      |

### 3. Picking a player

| Do                                     | You should see                                                       |
| -------------------------------------- | -------------------------------------------------------------------- |
| Tap the house.                         | One player card, a button "new player" and a button "enter a code".  |
| Tap "new player", then the back arrow. | Two cards with different signs of dots.                              |
| Tap the first card.                    | The two choices again, for that player. The choice "6–9" has a tick. |
| Reload the page.                       | Both cards are still there.                                          |

### 4. Entering a code (recovery)

| Do                                                                                          | You should see                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tap "enter a code".                                                                         | Six empty places and 32 keys: digits and letters without I, L, O and U. The key 0 also shows a small O, the key 1 a small I and L. Below them an erase button at the left and a send button at the right. The send button has a dashed line. |
| Tap the key 0 six times.                                                                    | The six places are full. The send button now has a solid line. Nothing is sent yet: no new `sent:` line.                                                                                                                                     |
| Tap send.                                                                                   | A message with a picture: the code did not work. The six characters stay.                                                                                                                                                                    |
| Tap erase six times. Then enter the code of the first player in the terminal, and tap send. | The two choices, for that player.                                                                                                                                                                                                            |
| Tap "6–9".                                                                                  | 15 levels, all solved, each with a star but level 2. **The numbers from 10 to 15 are easy to read, and no star covers a number.**                                                                                                            |

### 5. Language

| Do                                                                               | You should see                                                                 |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Tap the house. Tap "English".                                                    | The words are English.                                                         |
| Reload the page.                                                                 | Still English.                                                                 |
| Tap the first card (the player of step 2), then "6–9", then the settings button. | The language of this player, Indonesian, is back.                              |
| Tap "English" in the settings.                                                   | The words change at once. The terminal shows `sent: PATCH /api/v1/players/me`. |
| Tap the house, then "Bahasa Indonesia", then the first card again.               | The words are English again: the language is kept with the player.             |

### 6. Level map

| Do                                                                        | You should see                                                                                                               |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Tap "6–9" (the player of step 2), then a locked level.                    | A message with a lock picture: the level is still locked. Nothing opens.                                                     |
| Tap level 1.                                                              | The level: the number 1, its board, four controls below the board, the blocks, and a back arrow. The steps 12 to 20 play it. |
| Tap the back arrow.                                                       | The map again.                                                                                                               |
| Tap the back arrow, then "9–12".                                          | The map of the older group, with its own progress.                                                                           |
| Tap the house, then the third card (the player of the code), then "9–12". | Level 1 is solved and has a star, level 2 is open.                                                                           |

### 7. Settings

| Do                                                                                            | You should see                                                                                                                                                             |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tap the settings button on the map.                                                           | A large button "show a code", two buttons "enter a code" and "delete player", and the language switch. In "9–12" the buttons have words; in "6–9" they have pictures only. |
| Tap "show a code".                                                                            | A picture that says that the old code stops working (in "9–12" also a question in words), and a tick button. No new `sent:` line yet.                                      |
| Tap the tick.                                                                                 | Six large characters, and pictures for "write it down" and "works only once". The terminal shows `sent: POST /api/v1/players/me/recovery-code`.                            |
| Write the code on paper. Press and hold the characters for a moment.                          | No menu to copy the code.                                                                                                                                                  |
| Tap the back arrow.                                                                           | The settings again. The code is gone.                                                                                                                                      |
| Open a private window, open the same address, tap "enter a code", enter the code and send it. | The same player opens there, with the same map. Close that window afterwards.                                                                                              |

### 8. Delete a player

| Do                                                | You should see                                                                                                                                                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| In the settings of a player, tap "delete player". | The question: the animal, name and sign of the player at the top, pictures for deleting and for losing the progress (in "9–12" also words), and a tick button that is at another place than the button you tapped. |
| Tap the back arrow.                               | The settings. The player is still there. The terminal shows no `sent: DELETE` line.                                                                                                                                |
| Tap "delete player" again, then the tick.         | The start screen, without that card. The terminal shows `sent: DELETE /api/v1/players/me`.                                                                                                                         |
| Delete each other player in the same way.         | After the last one, the screen of the first visit: a large Play button, no card.                                                                                                                                   |

### 9. The Back button of the browser, and coming back

Do this with care in Safari and in Firefox.

| Do                                                                                                                                                                                           | You should see                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Open a new tab, and in it first any other page. Then open the address of the app in the same tab. Tap Play, "6–9", the settings button, "show a code" and the tick. A code is on the screen. | As in steps 2 and 7.                                                                                                       |
| Press the Back button of the browser.                                                                                                                                                        | The other page. The app is left.                                                                                           |
| Press the Forward button.                                                                                                                                                                    | The app again: the settings of the player or the start screen. **Never the code.** The terminal shows no new `sent:` line. |
| If you see the settings, tap the house.                                                                                                                                                      | The start screen. Your player cards are still there.                                                                       |

### 10. Touch, and both ways round (tablet)

| Do                                                                                                       | You should see                                                                                      |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Look at the start screen, the map, the settings and "enter a code" with the tablet upright, then across. | Nothing is cut off. You never have to scroll sideways.                                              |
| Use every button with one tap.                                                                           | Each one answers. No double tap, long press or drag is needed. A small button is never hard to hit. |

### 11. Screen reader (only if the device has one)

| Do                                                                                | You should see and hear                                                                                                                   |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Turn on the screen reader. Go through the start screen, the map and the settings. | Every button is read with a name, for example the name of the animal and of the player on a card, or the state and the number of a level. |

## Playing a level

Step 8 deleted the players. Press Ctrl+C and start the app again, without `--port`, so that there
are three new players with new codes. Open the new address. Players enter by "enter a code".

- The board shows a mouse, which you move, and a piece of cheese, which it has to reach. A brick
  wall blocks a square. A green circle marks the start square.
- Below the board are four controls: **Run** (a mouse that runs), **pause** (two bars), **back to the
  start square** (an arrow towards a green circle) and **skip to the end** (two arrows and a bar).
  While pause has stopped the mouse, it shows **go on** (a green arrow). A control that has nothing to
  do looks pale and does nothing.
- The **blocks** are: move (an arrow on a blue square), turn left (on a yellow circle), turn right
  (on an orange square) and, from level 9 for "6–9" and level 4 for "9–12", repeat (a green block
  with two arrows in a ring). The **program** is the list of the blocks that you have added. A mark in
  it, a dashed box, shows where the next block goes.
- Two arrow controls with that mark on them move it up and down. A tap on a block in the program
  **chooses** it, and more controls appear: move it up or down, put it into or take it out of a
  repeat, remove it (a red cross), and for a repeat fewer and more times.
- The numbers such as "2/12" say how many blocks are used and how many the level takes.
- The terminal shows `sent: POST /api/v1/runs` once for each tap on Run, and no line for any other
  tap in a level.

### 12. Building a program

| Do                                                                     | You should see                                                                                                                     |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Enter the code of the second player. Tap "6–9", then level 1.          | The number 1, the board, the four controls, three blocks, the two arrows of the mark and "0/12". Only Run can be used of the four. |
| Tap "move" twice.                                                      | Two blocks, one below the other, the mark below them, "2/12".                                                                      |
| Tap the arrow that moves the mark up. Tap "turn right".                | The turn stands between the two moves, "3/12".                                                                                     |
| Tap the turn in the program.                                           | It is chosen. Controls appear to move it up or down, into or out of a repeat (these two are pale here) and to remove it.           |
| Tap "move the block down", then "remove".                              | The turn goes to the end, then it is gone. "2/12".                                                                                 |
| Tap "move" until there are twelve blocks, then once more.              | "12/12". The last tap adds nothing; a picture says that there is no room.                                                          |
| Tap a block, then "remove", until the program is empty (twelve times). | "0/12". The picture of the full program is gone.                                                                                   |

### 13. Running, and the hints

Stay on level 1. "Remove all" means: tap a block, then "remove", until "0/12".

| Do                                                   | You should see                                                                                                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tap "move" three times, then Run.                    | The mouse walks square by square, the block that runs is marked. At the wall it tries and stays. Then a picture hint about the wall. The terminal shows one `sent: POST /api/v1/runs` line. |
| Tap "move" once more.                                | The hint is gone and the mouse is at the start again. "4/12".                                                                                                                               |
| Remove all. Tap "turn left", "move", then Run.       | A hint about the edge of the board.                                                                                                                                                         |
| Remove all. Tap "move", then Run.                    | The mouse walks one square. A hint that the cheese is still ahead.                                                                                                                          |
| Remove all. Tap Run with the empty program.          | The same kind of hint at once; the mouse does not move. One `sent:` line for this tap too.                                                                                                  |
| Tap "turn left" twelve times, then Run. Tap "pause". | The mouse turns on the spot. At "pause" it stops, and the control becomes "go on". The blocks of the program cannot be changed.                                                             |
| Tap "go on", then "back to the start square".        | It goes on; then the mouse looks as at the start and waits.                                                                                                                                 |
| Tap "go on", then "skip to the end".                 | The hint comes at once. No new `sent:` line since the tap on Run.                                                                                                                           |

### 14. Success, the star and the next level

| Do                                                                                                   | You should see                                                                                                 |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Remove all. Tap "move", "move", "turn right", "move", "move", "turn left", "move", "move", then Run. | The mouse reaches the cheese. A success picture with a full star, and beside it "play again" and "next level". |
| Tap "play again".                                                                                    | The success is gone, the mouse is at the start, the program is still there.                                    |
| Tap "turn left" and "turn right" (they go to the end of the program), then Run.                      | Success again, now with an **empty** star.                                                                     |
| Tap "next level".                                                                                    | The number 2, another board, only two blocks (move and turn right), an empty program.                          |
| Tap the back arrow.                                                                                  | The map. Level 1 is solved and still has its star.                                                             |

### 15. Repeat

| Do                                                                                                          | You should see                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| On the map of the second player ("6–9"), tap level 9.                                                       | Four blocks, one of them "repeat".                                                                                                   |
| Tap "repeat".                                                                                               | A frame with the number 2, and the mark inside the frame.                                                                            |
| Tap "move", "turn right", "move", "turn left".                                                              | All four stand inside the frame.                                                                                                     |
| Tap the repeat (its block with the number). Tap "more times" three times.                                   | The number is 5, "5/12".                                                                                                             |
| Tap the arrow that moves the mark up, then "repeat".                                                        | Nothing is added. A picture says that no repeat goes in here.                                                                        |
| Tap "move", then choose the move below the four (the fifth inside the frame). Tap "take out of the repeat". | First five blocks inside the frame, then the last one stands below the frame.                                                        |
| With it still chosen, tap "put into the repeat", then "remove".                                             | It goes back into the frame, then it is gone. "5/12".                                                                                |
| Tap Run.                                                                                                    | The mouse climbs the stairs; the blocks inside the frame are marked one after the other, five times round. Success with a full star. |
| Tap "play again". Tap the repeat, then "remove".                                                            | The frame is gone and the four blocks it held remain, "4/12".                                                                        |

### 16. Nested repeats and the older group

| Do                                                                                                                                                                                  | You should see                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tap the back arrow, then the house. Enter the code of the third player. Tap "9–12", then level 9.                                                                                   | The words are English. The blocks have words, and beside or below the program stands the program as text.                                                            |
| Tap "Repeat", "Repeat", then "Turn left" three times.                                                                                                                               | Two frames, one in the other, with the three turns inside. "5/20".                                                                                                   |
| Tap "Repeat" (the mark is still in the inner frame).                                                                                                                                | Nothing is added; a sentence says that a Repeat block cannot go in here.                                                                                             |
| Tap the inner repeat and "More times" seven times; the same for the outer one.                                                                                                      | Both show 9. The text reads `repeat 9 { repeat 9 { turn_left() turn_left() turn_left() } }`.                                                                         |
| Tap Run, wait a few seconds, tap "Skip to the end".                                                                                                                                 | The mouse turns and turns; after the skip a picture and a sentence that the whole program went on without reaching the goal. No block is marked.                     |
| Remove all. Tap "Move" four times, then Run.                                                                                                                                        | It stops at the wall. A picture, a sentence about the wall, and the fourth block is marked.                                                                          |
| Remove all. Tap "Turn left", "Move", then Run.                                                                                                                                      | A sentence about the edge of the board; the "Move" block is marked.                                                                                                  |
| Remove all. Tap "Move", then Run.                                                                                                                                                   | A sentence that there is still some way to go; the end of the program is marked.                                                                                     |
| Remove all. Tap "Repeat", "Repeat", "Move"; the arrow that moves the mark down once; "Turn right", "Repeat", "Move"; the arrow down once; "Turn left"; the arrow down once; "Move". | The text reads `repeat 2 { repeat 2 { move() } turn_right() repeat 2 { move() } turn_left() } move()`.                                                               |
| Choose each of the two inner repeats in turn and tap "More times" once. Then tap Run.                                                                                               | The text has `repeat 3` twice inside `repeat 2`, "8/20". The mouse reaches the cheese: success, the words "You made it to the goal!", a full star, and "next level". |

### 17. The last level

| Do                                                                                     | You should see                                                                                              |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Tap the back arrow, then the house. Enter the code of the first player. Tap "6–9", 15. | The number 15, an empty program. The words are Indonesian again.                                            |
| Tap "move" four times, then Run.                                                       | Success with a full star, "play again", **no** "next level". The back arrow at the top is marked in colour. |
| Tap the back arrow.                                                                    | The map.                                                                                                    |

### 18. Leaving and coming back

| Do                                                                                 | You should see                                              |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| On the map of step 17, tap level 3. Tap "move" twice. Tap the back arrow, level 3. | The two blocks are still there.                             |
| Tap the back arrow, level 4.                                                       | An empty program.                                           |
| Tap the back arrow, level 15.                                                      | Empty: a solved program that was not changed is not kept.   |
| Tap the back arrow, level 3, then reload the page.                                 | The start screen. No line that begins with `sent:`.         |
| Tap the card of the first player, "6–9", level 3.                                  | An empty program: a reload does not keep it.                |
| Tap "move" twice. Tap the back arrow, the house, the same card, "6–9", level 3.    | An empty program: the start screen does not keep it either. |

### 19. The Back button of the browser during a playback

Do this with care in Safari and in Firefox.

| Do                                                                                                                                                 | You should see                                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open a new tab with any other page, then the address of the app in it. Tap the first card, "6–9", level 3. Tap "turn left" twelve times, then Run. | The mouse turns. One `sent:` line.                                                                                                                        |
| Before it stops, press the Back button of the browser.                                                                                             | The other page. The app is left.                                                                                                                          |
| Press the Forward button.                                                                                                                          | Either the start screen, or level 3 again with the program and the mouse at the start. **Never a playback that runs by itself,** and no new `sent:` line. |

### 20. When the server does not answer

| Do                                                                                                         | You should see                                                                                                             |
| ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Open level 3 again. Remove all blocks, tap "move" once. In the terminal type `e` and press Enter. Tap Run. | A message with a picture: something went wrong. The program stays. The terminal shows `sent: POST /api/v1/runs (refused)`. |
| Type `e` again. Tap Run.                                                                                   | The mouse walks and a hint comes. The message is gone.                                                                     |
| Tap the back arrow. Type `e`. Tap level 4.                                                                 | A message with a picture and a button to try again; no board.                                                              |
| Type `e` again. Tap try again.                                                                             | The board of level 4.                                                                                                      |

On the tablet, do steps 12 to 20 upright and across. Turn it once during a playback: the playback
goes on, and nothing is cut off sideways.

## Results

Write "works" or the number of a fault in each field.

| Step                       | Chrome | Firefox | Safari | Tablet, upright | Tablet, across |
| -------------------------- | ------ | ------- | ------ | --------------- | -------------- |
| 1. First visit             |        |         |        |                 |                |
| 2. Play and the pathway    |        |         |        |                 |                |
| 3. Picking a player        |        |         |        |                 |                |
| 4. Entering a code         |        |         |        |                 |                |
| 5. Language                |        |         |        |                 |                |
| 6. Level map               |        |         |        |                 |                |
| 7. Settings                |        |         |        |                 |                |
| 8. Delete a player         |        |         |        |                 |                |
| 9. Back and coming back    |        |         |        |                 |                |
| 10. Touch, both ways round | -      | -       | -      |                 |                |
| 11. Screen reader          |        |         |        |                 |                |
| 12. Building a program     |        |         |        |                 |                |
| 13. Running and hints      |        |         |        |                 |                |
| 14. Success and next level |        |         |        |                 |                |
| 15. Repeat                 |        |         |        |                 |                |
| 16. Nested repeats         |        |         |        |                 |                |
| 17. The last level         |        |         |        |                 |                |
| 18. Leaving, coming back   |        |         |        |                 |                |
| 19. Back during a playback |        |         |        |                 |                |
| 20. No answer              |        |         |        |                 |                |

## Faults

| Number | Device | Step | What you did | What you saw |
| ------ | ------ | ---- | ------------ | ------------ |
| 1      |        |      |              |              |
| 2      |        |      |              |              |
| 3      |        |      |              |              |
| 4      |        |      |              |              |
