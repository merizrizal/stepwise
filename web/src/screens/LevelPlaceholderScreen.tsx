// Stands where the play screen will be (WR-M6). It shows which level was opened and claims
// nothing. The frame leads back to the map.

import { Picture, useApp, useNow } from "../app/controls.tsx";
import { signs } from "../art/index.ts";
import styles from "./LevelPlaceholderScreen.module.css";

export function LevelPlaceholderScreen() {
  const { place, screens } = useApp();
  const level = useNow(screens, place.level);
  return (
    <>
      <Picture address={signs.neutral.picture} isLarge />
      <p className={styles.number}>{level?.position}</p>
    </>
  );
}
