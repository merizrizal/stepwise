// The program of a level as code, to read and no more (GR-V1, GR-V2). Who gets one, and its text,
// are decided in play-view.ts. It is no control and nothing in it can be changed. It is no list,
// so that no search takes it for a recovery code, and it is marked as not to be translated,
// because it is code.

import { notTranslated } from "../app/code-input.ts";
import { useLanguage } from "../app/controls.tsx";
import type { Text } from "../translations.ts";
import styles from "./CodePreview.module.css";

export function CodePreview({ text }: { readonly text: Text }) {
  const language = useLanguage();
  return (
    <pre className={styles.preview} translate={notTranslated}>
      {text[language]}
    </pre>
  );
}
