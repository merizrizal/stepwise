// The board of a level as one picture (GR-B1 to GR-B4): its rows from the top, and the character
// above them. It is no control, and nothing in it takes the focus. Where the character stands and
// looks is what the view says, and it moves there and shows an attempt at a wall by the classes of
// the style alone (GR-A1, GR-A2, GR-A7). Place and size come from those classes and never from a
// style of an element (INV-5).

import type { Direction } from "../api/play-answers.ts";
import { useLanguage } from "../app/controls.tsx";
import { characterPictures, groundPictures } from "../art/index.ts";
import styles from "./Board.module.css";
import { asOnePicture, type BoardView, type CharacterView, noName } from "./play-view.ts";

// The side of a cell for each size of a grid, and the steps from the left and from the top.
const sizes: Readonly<Record<number, string | undefined>> = {
  5: styles.of5,
  6: styles.of6,
  7: styles.of7,
  8: styles.of8,
};
const columns = [
  styles.x0,
  styles.x1,
  styles.x2,
  styles.x3,
  styles.x4,
  styles.x5,
  styles.x6,
  styles.x7,
];
const lines = [
  styles.y0,
  styles.y1,
  styles.y2,
  styles.y3,
  styles.y4,
  styles.y5,
  styles.y6,
  styles.y7,
];
const facing: Readonly<Record<Direction, string | undefined>> = {
  north: styles.north,
  east: styles.east,
  south: styles.south,
  west: styles.west,
};

export function Board({ board: { name, rows, character } }: { readonly board: BoardView }) {
  const language = useLanguage();
  return (
    <div className={styles.board} {...asOnePicture(name[language])}>
      <div className={`${styles.grid} ${sizes[rows.length]}`}>
        {rows.map((row) => (
          <div key={row[0]?.y} className={styles.row}>
            {row.map(({ x, ground }) => (
              <div key={x} className={styles.cell}>
                <Drawing address={groundPictures[ground]} />
              </div>
            ))}
          </div>
        ))}
        <Character {...character} />
      </div>
    </div>
  );
}

// One element from the first step to the last, so that the style can move it.
function Character({ x, y, direction, isSliding, isBumping }: CharacterView) {
  const kinds = [
    styles.character,
    columns[x],
    lines[y],
    isSliding && styles.sliding,
    isBumping && styles.bumping,
    isBumping && facing[direction],
  ];
  return (
    <div className={kinds.filter(Boolean).join(" ")}>
      <Drawing address={characterPictures[direction]} />
    </div>
  );
}

function Drawing({ address }: { readonly address: string }) {
  return <img className={styles.drawing} src={address} alt={noName} draggable={false} />;
}
