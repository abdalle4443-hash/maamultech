# MaamulTech School Hub — 9 November 2026 update

## Added

- Weekly timetable module with Class, Academic Year and Term filters.
- Six-day timetable grid and eight configurable lesson slots (display periods).
- School administrators can add/replace lessons and remove them; teachers have read-only timetable access.
- Teacher double-booking is blocked when the same teacher is assigned to different classes in the same period, academic year and term.
- HR daily staff attendance (Present / Absent / Late), saved by date.
- Messages can open the device SMS composer with the selected guardian and prefilled message; delivery remains a manual action in the device's messaging app.

## UI cleanup

- Removed the “No real payments” phrase from the signed-in application footer.
- Removed the “Partly built” dashboard badges. HR, Messages and Settings now expose the implemented functions without those badges.

## Data and isolation

- Timetable and staff attendance are stored in the current school workspace JSONB document. They use the existing per-school authenticated workspace and three-way sync/merge, so no new SQL migration is needed.
- Added a merge test covering timetable and staff attendance records.

## Validation limitation

- `npm ci` timed out in this environment. `tsc --noEmit` could not complete because project dependencies/type definitions (`vite/client`, `vitest/globals`) were not installed. Run `npm install`, then `npm run check` and `npm run build` locally before deployment.
