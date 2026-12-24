// What stands around every screen: the ways out, the waiting sign, the open profile and
// the message area (WR-W5, WR-C6, WR-P2).

import { type ReactNode, useEffect, useRef } from "react";
import { signs } from "../art/index.ts";
import { Picture, ProfileSign, SignControl, useApp, useLanguage, useNow } from "./controls.tsx";
import styles from "./Frame.module.css";
import type { Visit } from "./navigation.ts";
import { shownProfile, waysOut } from "./state.ts";

interface FrameProps {
  readonly visit: Visit;
  // False for the first screen of the page, which nobody has moved to.
  readonly takesFocus: boolean;
  readonly children: ReactNode;
}

// To be made anew for each visit.
export function Frame({ visit, takesFocus, children }: FrameProps) {
  const { screens } = useApp();
  const frame = useRef<HTMLElement>(null);
  const profile = shownProfile(visit);

  // The control that was tapped is gone, so the focus goes into the new screen, which is
  // shown from its top (WR-A5).
  useEffect(() => {
    if (takesFocus) {
      frame.current?.focus({ preventScroll: true });
      frame.current?.scrollIntoView();
    }
  }, [takesFocus]);

  return (
    <main ref={frame} className={styles.frame} tabIndex={-1}>
      <div className={styles.bar}>
        <div className={styles.ways}>
          {waysOut(visit).map(({ to, sign }) => (
            <SignControl key={to} sign={sign} onTap={() => screens.goBack(to)} />
          ))}
        </div>
        <WaitingArea />
        {profile !== undefined && <ProfileSign profile={profile} />}
      </div>
      <MessageArea />
      <div className={styles.content}>{children}</div>
    </main>
  );
}

// Also for a screen that waits for a reading of its own.
export function WaitingSign() {
  return (
    <span className={styles.turning}>
      <Picture address={signs.waiting.picture} name={signs.waiting.name[useLanguage()]} />
    </span>
  );
}

// The next two are there also when they are empty, because a screen reader announces only
// what comes into a place that it knows.
function WaitingArea() {
  const { waiting } = useApp();
  const isShown = useNow(waiting, waiting.isShown);
  return <output className={styles.waiting}>{isShown && <WaitingSign />}</output>;
}

function MessageArea() {
  const { messages } = useApp();
  const language = useLanguage();
  const message = useNow(messages, messages.shown);
  return (
    <output>
      {message !== undefined && (
        <span className={styles.message}>
          <Picture address={message.sign.picture} />
          <span>{message.text[language]}</span>
        </span>
      )}
    </output>
  );
}
