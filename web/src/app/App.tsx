// Shows the current screen inside the frame, and the general error when a screen cannot
// be drawn.

import { Component, type ComponentType, type ReactNode, StrictMode, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import "../properties.css";
import { signs } from "../art/index.ts";
import { CodeEntryScreen } from "../screens/CodeEntryScreen.tsx";
import { DeleteScreen } from "../screens/DeleteScreen.tsx";
import { ExplanationScreen } from "../screens/ExplanationScreen.tsx";
import { LevelPlaceholderScreen } from "../screens/LevelPlaceholderScreen.tsx";
import { MapScreen } from "../screens/MapScreen.tsx";
import { PathwayScreen } from "../screens/PathwayScreen.tsx";
import { RemoveCardScreen } from "../screens/RemoveCardScreen.tsx";
import { SettingsScreen } from "../screens/SettingsScreen.tsx";
import { CodeScreen, ShowCodeScreen } from "../screens/ShowCodeScreen.tsx";
import { StartScreen } from "../screens/StartScreen.tsx";
import { translations } from "../translations.ts";
import { AppContext, Picture, useLanguage, useNow } from "./controls.tsx";
import { Frame } from "./Frame.tsx";
import type { ScreenName, Visit } from "./navigation.ts";
import type { AppState } from "./state.ts";

// By its type a screen that belongs to a profile gets a visit that has one.
type VisitOf<Name extends ScreenName> = Visit & { readonly screen: Name };

// What stands in the frame on each screen.
export type ScreenContent = {
  readonly [Name in ScreenName]?: ComponentType<{ readonly visit: VisitOf<Name> }>;
};

// A screen that is missing here is not built yet.
const ownContent: ScreenContent = {
  start: StartScreen,
  "card-removal": RemoveCardScreen,
  "full-browser": ExplanationScreen,
  "no-storage": ExplanationScreen,
  "newer-data": ExplanationScreen,
  "damaged-data": ExplanationScreen,
  "not-saved": ExplanationScreen,
  pathway: PathwayScreen,
  map: MapScreen,
  level: LevelPlaceholderScreen,
  settings: SettingsScreen,
  "show-code": ShowCodeScreen,
  code: CodeScreen,
  deletion: DeleteScreen,
  "code-entry": CodeEntryScreen,
  "general-error": GeneralError,
};

// Claims nothing: a picture, and the way back of the frame.
function NotBuiltYet() {
  return (
    <Picture address={signs.neutral.picture} name={signs.neutral.name[useLanguage()]} isLarge />
  );
}

function GeneralError() {
  return (
    <>
      <Picture address={signs.generalError.picture} isLarge />
      <p>{translations.errors.general[useLanguage()]}</p>
    </>
  );
}

interface FaultBoundaryProps {
  readonly onFault: () => void;
  readonly children: ReactNode;
}

// Only a class can be told about a fault. It draws nothing for the moment until the error
// screen, which is another visit, takes its place.
class FaultBoundary extends Component<FaultBoundaryProps, { readonly hasFault: boolean }> {
  override state = { hasFault: false };

  static getDerivedStateFromError() {
    return { hasFault: true };
  }

  override componentDidCatch() {
    this.props.onFault();
  }

  override render() {
    return this.state.hasFault ? null : this.props.children;
  }
}

interface AppProps {
  readonly state: AppState;
  readonly content: ScreenContent;
}

function App({ state, content }: AppProps) {
  const visit = useNow(state.screens, state.screens.shown);
  const [firstVisit] = useState(visit);
  // The table has the component for the visits of this screen, which the type of a look-up
  // cannot say.
  const Content = (content[visit.screen] ?? NotBuiltYet) as ComponentType<{ visit: Visit }>;
  return (
    <AppContext value={state}>
      <FaultBoundary key={visit.number} onFault={state.showFault}>
        <Frame visit={visit} takesFocus={visit !== firstVisit}>
          <Content visit={visit} />
        </Frame>
      </FaultBoundary>
    </AppContext>
  );
}

// Without handlers of its own React writes errors to the console, also in production.
// The app writes nothing there.
function writeNothing(): void {
  // Nothing to do.
}

// To be called once for each page. Only tests give more content.
export function showApp(container: Element, state: AppState, more: ScreenContent = {}): void {
  const content = { ...ownContent, ...more };
  state.listen(flushSync);
  createRoot(container, {
    onCaughtError: writeNothing,
    onUncaughtError: writeNothing,
    onRecoverableError: writeNothing,
  }).render(
    <StrictMode>
      <App state={state} content={content} />
    </StrictMode>,
  );
}
