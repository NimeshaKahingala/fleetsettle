import type { PhotoSlotDef } from "../../components/PhotoCapture.js";

/**
 * GAP-241/W-30, UI §6.3: a condition set's named slots — the vehicle's
 * exterior faces, its interior, and any existing marks (UC-10/UC-16's own
 * "exterior faces, interior, existing marks"). One list, shared by the
 * handover set (F-2.1 step 6) and the return set (F-2.6 step 5), so the two
 * are photographed against the same frame and can later be compared face
 * for face. Every slot is optional — nothing here is required to save the
 * lease or close it (U-2); the pair is what gives it evidential value, not
 * any single photo.
 */
export const CONDITION_PHOTO_SLOTS: PhotoSlotDef[] = [
  { key: "front", label: "Front" },
  { key: "back", label: "Back" },
  { key: "left", label: "Left" },
  { key: "right", label: "Right" },
  { key: "interior", label: "Interior" },
  { key: "marks", label: "Existing marks" },
];
