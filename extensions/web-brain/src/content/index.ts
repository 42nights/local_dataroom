import { initReadableCapture } from "./capture-readable";
import { initSelectionCapture } from "./capture-selection";
import { initHotkeyCapture } from "./capture-hotkey";

// Run all capture modes
initReadableCapture();
initSelectionCapture();
initHotkeyCapture();
