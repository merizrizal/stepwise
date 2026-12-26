// The parts that every screen is made of. None of them holds a text: names and words come
// from the translation file, by way of the signs (WR-L2).

import { createContext, type ReactNode, useContext, useSyncExternalStore } from "react";
import { avatarPicture, cueSign, type Sign, signs } from "../art/index.ts";
import type { Language } from "../keys.ts";
import type { ProfileHandle } from "../storage/profiles.ts";
import { avatarName, nicknameWord } from "../text.ts";
import styles from "./controls.module.css";
import { type AppState, type Changing, noLooks, plainButton } from "./state.ts";

// One for each page. App gives it to everything below.
export const AppContext = createContext<AppState | undefined>(undefined);

export function useApp(): AppState {
  const app = useContext(AppContext);
  if (app === undefined) {
    throw new Error();
  }
  return app;
}

// The value that is right now. It must be the same one until it changes.
export function useNow<T>(source: Changing, read: () => T): T {
  return useSyncExternalStore(source.onChange, read);
}

export function useLanguage(): Language {
  const { language } = useApp();
  return useNow(language, language.shown);
}

interface PictureProps {
  readonly address: string;
  // Left out when the word stands beside the picture or the control has the name. Then a
  // screen reader hears it once.
  readonly name?: string;
  readonly isLarge?: boolean;
}

export function Picture({ address, name = "", isLarge = false }: PictureProps) {
  return (
    <img
      className={isLarge ? `${styles.picture} ${styles.large}` : styles.picture}
      src={address}
      alt={name}
      draggable={false}
    />
  );
}

interface ControlProps {
  // What a screen reader says, from the translation file. It is the whole name: nothing
  // inside the control is read out besides.
  readonly name: string;
  readonly onTap: () => void;
  // While its action runs, a tap does nothing (WR-C6). It keeps the focus, which a
  // disabled button would lose.
  readonly isBusy?: boolean;
  // While there is nothing to do with it yet, a tap does nothing either. It has the dashed
  // line and a pale picture, and no hourglass, because there is nothing to wait for.
  readonly isOff?: boolean;
  // For one of several choices: whether it is the current one. The control shows it by a
  // thicker line, and what is inside it by another shape (WR-A4).
  readonly isChosen?: boolean;
  // The language of the name, where it is not that of the page.
  readonly language?: Language;
  readonly children: ReactNode;
}

// The one button of the app.
export function Control({
  name,
  onTap,
  isBusy,
  isOff = false,
  isChosen,
  language,
  children,
}: ControlProps) {
  // A control that can rest has the room for its hourglass also while it does not, so that
  // it keeps its size.
  const kinds = [styles.control, isBusy !== undefined && styles.waits, isOff && styles.off];
  return (
    <button
      type={plainButton}
      className={kinds.filter(Boolean).join(" ")}
      aria-label={name}
      aria-disabled={isBusy === true || isOff}
      aria-pressed={isChosen}
      lang={language}
      onClick={() => {
        if (!isBusy && !isOff) {
          onTap();
        }
      }}
    >
      {children}
      {isBusy && (
        <span className={styles.busy}>
          <Picture address={signs.waiting.picture} />
        </span>
      )}
    </button>
  );
}

interface SignControlProps extends Omit<ControlProps, "name" | "children"> {
  readonly sign: Sign;
  // Whether the word stands below the picture.
  readonly withWord?: boolean;
}

export function SignControl({ sign, withWord = false, ...others }: SignControlProps) {
  const word = sign.name[useLanguage()];
  return (
    <Control name={word} {...others}>
      <Picture address={sign.picture} />
      {withWord && <span>{word}</span>}
    </Control>
  );
}

// The second sign of a profile (WR-P2).
export function Cue({ mark }: { readonly mark: number }) {
  const { picture, name, numeral } = cueSign(mark);
  return (
    <span className={styles.cue}>
      <Picture address={picture} name={name[useLanguage()]} />
      {numeral !== undefined && (
        <span className={styles.numeral} aria-hidden={true}>
          {numeral}
        </span>
      )}
    </span>
  );
}

// The avatar, the nickname and the cue of a profile, as far as they are known.
export function ProfileSign({ profile }: { readonly profile: ProfileHandle }) {
  const { cards, shownList } = useApp();
  const language = useLanguage();
  const { nickname, avatar } = useNow(cards, () => cards.looksOf(profile)) ?? noLooks;
  const { profiles } = useNow(shownList, shownList.read);
  const mark = profiles.find(({ handle }) => handle === profile)?.mark;
  return (
    <span className={styles.profile}>
      <Picture address={avatarPicture(avatar)} name={avatarName(avatar, language)} />
      <span>{nicknameWord(nickname, language)}</span>
      {mark !== undefined && <Cue mark={mark} />}
    </span>
  );
}
