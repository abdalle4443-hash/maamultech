# Timetable redesign and AI results import

## Timetable (`/timetable`)

- Five school days (Saturday–Wednesday) and the bell schedule 07:30–12:15 with the 09:45–10:00 break. Edit `SCHEDULE` in `src/lib/timetable.ts` to add or change periods (for example Period 7 and 8); the grid, counts and free periods follow.
- Select class, academic year and term; add/edit a lesson (subject, teacher, room) by clicking a slot; drag a lesson to another slot (dropping on a lesson swaps the two). On touch screens use the grip button, then tap the target slot.
- Teacher double-booking is blocked (also in the teacher picker, which greys out busy teachers) and so is using the same room for two classes at the same time.
- Summary cards (classes, teachers, weekly lessons, free periods), colour-coded subjects, responsive layout (day tabs on phones).
- Data format is unchanged (`TimetableEntry`); no backend or SQL change. Older lessons on Thursday/Friday or outside the new periods are kept but not drawn; the page says how many.

## Exams: Import Results

- Exams → open an exam → **Import Results**: drag and drop or choose a JPG/PNG/PDF (max 6 MB), AI reads name, student ID, subject and marks, rows are matched to the class's students (by ID, then name, then similar name), and a review screen lets the teacher preview the document, edit values, fix unmatched students, remove rows and see duplicates, negative or too-high marks before **Save Results**.
- Saving writes the marks into the exam exactly like the Marks Entry table (other students' marks are untouched).
- New server function `postgresExtractResults` (school admin and teacher only, 20 reads/hour per user). It saves nothing. Choose an OCR provider with `OCR_PROVIDER` (`openai`, `gemini`, `azure` or `tesseract`) and set that provider's credentials (see `.env.example`).
- Logic and tests: `src/lib/results-import.ts`, `src/lib/timetable.ts`, `src/test/results-import.test.ts`, `src/test/timetable.test.ts`.

## Not verified here

`npm install` was not possible, so `tsc`, ESLint/Prettier, the full test run and `npm run build` were not run. The pure-logic tests (31 cases) were run with a small harness and pass. Run `npm run format`, then `npm run check` and `npm run build`. OCR providers are exercised by `src/test/ocr.test.ts` (mocked HTTP) and Tesseract was run on a real image.
