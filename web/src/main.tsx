import { apiClient } from "./api/client.ts";
import { showApp } from "./app/App.tsx";
import { appState } from "./app/state.ts";

// index.html holds this element. Without it nothing can be shown.
const container = document.getElementById("root");
if (container === null) {
  throw new Error();
}

showApp(container, appState(window, apiClient({ clock: window })));
