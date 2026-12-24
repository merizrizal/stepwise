// The real app and frame with a few made-up screens, because the app itself has none yet.
// A browser test builds this page into a temporary directory.

import { showApp } from "../../../src/app/App.tsx";
import { SignControl, useApp, useNow } from "../../../src/app/controls.tsx";
import type { Visit } from "../../../src/app/navigation.ts";
import { signs } from "../../../src/art/index.ts";
import { bench } from "./bench.ts";

function Start() {
  const { actions } = useApp();
  const isAdding = useNow(actions, bench.isAdding);
  return <SignControl sign={signs.play} withWord isBusy={isAdding} onTap={bench.play} />;
}

function Warning({ visit }: { readonly visit: Visit }) {
  const { actions } = useApp();
  const isMaking = useNow(actions, () => bench.isMaking(visit.profile));
  return <SignControl sign={signs.confirm} isBusy={isMaking} onTap={() => bench.makeCode(visit)} />;
}

function Code() {
  const { codes } = useApp();
  return <p>{useNow(codes, codes.shownCode)}</p>;
}

function Level() {
  if (bench.hasFault) {
    throw new Error(bench.app.screens.shown().screen);
  }
  return null;
}

const container = document.getElementById("root");
if (container !== null) {
  showApp(container, bench.app, {
    start: Start,
    "show-code": Warning,
    code: Code,
    level: Level,
  });
}
