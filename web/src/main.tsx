import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// Without handlers of its own React writes errors to the console, also in
// production. The app writes nothing there.
function writeNothing(): void {
  // Nothing to do.
}

// index.html holds this element. Without it nothing can be shown.
const container = document.getElementById("root");
if (container === null) {
  throw new Error();
}

createRoot(container, {
  onCaughtError: writeNothing,
  onUncaughtError: writeNothing,
  onRecoverableError: writeNothing,
}).render(<StrictMode />);
