// The levels of a pathway as the server lists them (WR-M). Each is a picture of its state,
// its number and a star that was earned. The frame shows whose map it is and leads back.

import type { ListedLevel } from "../api/outcome.ts";
import { Control, Picture, SignControl, useApp, useLanguage, useNow } from "../app/controls.tsx";
import { WaitingSign } from "../app/Frame.tsx";
import type { Visit } from "../app/navigation.ts";
import { signs } from "../art/index.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import {
  levelFace,
  type MapView,
  mapView,
  openSettings,
  readMapAgain,
  tapLevel,
} from "./level-map.ts";
import styles from "./MapScreen.module.css";

type MapVisit = Visit & { readonly profile: ProfileHandle };

export function MapScreen({ visit }: { readonly visit: MapVisit }) {
  const app = useApp();
  const { isWaiting, note, levels, canReadAgain } = mapView(useNow(app.map, app.map.state));
  return (
    <div className={styles.map}>
      <div className={styles.place}>
        {/* There from the beginning, so that a screen reader announces what comes into it. */}
        <output className={styles.news}>
          {isWaiting && (
            <span className={styles.waiting}>
              <WaitingSign />
            </span>
          )}
          {note !== undefined && <Note {...note} />}
        </output>
        {levels.length > 0 && (
          <ol className={styles.levels}>
            {levels.map((level) => (
              <Level key={level.id} visit={visit} level={level} />
            ))}
          </ol>
        )}
      </div>
      <div className={styles.below}>
        {canReadAgain && (
          <SignControl sign={signs.tryAgain} withWord onTap={() => readMapAgain(app, visit)} />
        )}
        <div className={styles.settings}>
          <SignControl sign={signs.settings} withWord onTap={() => openSettings(app, visit)} />
        </div>
      </div>
    </div>
  );
}

function Note({ sign, text }: NonNullable<MapView["note"]>) {
  const language = useLanguage();
  return text === undefined ? (
    <Picture address={sign.picture} name={sign.name[language]} isLarge />
  ) : (
    <>
      <Picture address={sign.picture} isLarge />
      <span>{text[language]}</span>
    </>
  );
}

interface LevelProps {
  readonly visit: MapVisit;
  readonly level: ListedLevel;
}

function Level({ visit, level }: LevelProps) {
  const app = useApp();
  const { picture, star, name } = levelFace(level, useLanguage());
  return (
    <li className={styles.level}>
      <Control name={name} onTap={() => tapLevel(app, visit, level)}>
        <span className={styles.face}>
          <Picture address={picture} />
          <span className={styles.number}>{level.position}</span>
          {star !== undefined && (
            <span className={styles.star}>
              <Picture address={star} />
            </span>
          )}
        </span>
      </Control>
    </li>
  );
}
