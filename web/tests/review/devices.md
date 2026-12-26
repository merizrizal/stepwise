# Check on real devices (V-18)

This is an empty form for a person. To use it, copy it to a place outside the project, fill in the
copy, and keep the copy there. Write no name of a person, no address and no code into this file.

The check asks whether the app works on a laptop (Chrome, Firefox and Safari) and on a 10-inch
tablet with touch, both ways round.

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

| Do                                | You should see                                                       |
| --------------------------------- | -------------------------------------------------------------------- |
| Tap the house.                    | One player card, a button "new player" and a button "enter a code".  |
| Tap "new player", then the house. | Two cards with different signs of dots.                              |
| Tap the first card.               | The two choices again, for that player. The choice "6–9" has a tick. |
| Reload the page.                  | Both cards are still there.                                          |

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

| Do                                                                        | You should see                                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Tap "6–9" (the player of step 2), then a locked level.                    | A message with a lock picture: the level is still locked. Nothing opens.                   |
| Tap level 1.                                                              | A screen with a picture and the number 1, and a back arrow. (The game itself comes later.) |
| Tap the back arrow.                                                       | The map again.                                                                             |
| Tap the back arrow, then "9–12".                                          | The map of the older group, with its own progress.                                         |
| Tap the house, then the third card (the player of the code), then "9–12". | Level 1 is solved and has a star, level 2 is open.                                         |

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

## Faults

| Number | Device | Step | What you did | What you saw |
| ------ | ------ | ---- | ------------ | ------------ |
| 1      |        |      |              |              |
| 2      |        |      |              |              |
| 3      |        |      |              |              |
| 4      |        |      |              |              |
