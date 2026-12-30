// The board of a level as one picture (GR-B1 to GR-B4): its rows from the top, and the character
// above the ground of the start. It is no control, and nothing in it takes the focus. Place and size
// come from the classes of the style and never from an element (INV-5).

import { useLanguage } from "../app/controls.tsx";
import { characterPictures, groundPictures } from "../art/index.ts";
import styles from "./Board.module.css";
import { asOnePicture, type BoardView, noName } from "./play-view.ts";

export function Board({ board: { name, rows } }: { readonly board: BoardView }) {
  const language = useLanguage();
  return (
    <div className={styles.board} {...asOnePicture(name[language])}>
      {rows.map((row) => (
        <div key={row[0]?.y} className={styles.row}>
          {row.map(({ x, ground, character }) => (
            <div key={x} className={styles.cell}>
              <Drawing address={groundPictures[ground]} />
              {character !== undefined && <Drawing address={characterPictures[character]} />}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function Drawing({ address }: { readonly address: string }) {
  return <img className={styles.drawing} src={address} alt={noName} draggable={false} />;
}
