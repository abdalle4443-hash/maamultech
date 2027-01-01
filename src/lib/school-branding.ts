import type { AppState, SchoolInfo } from "./types";

/**
 * School name/logo must never vanish as a side effect.
 *
 * The workspace `school` object is edited from several places (Settings
 * form, logo upload, two-device merge, a newly invited staff member's
 * first sync). A stale or empty copy of that object used to overwrite the
 * saved name/logo, so after staff were invited the header fell back to
 * "MaamulTech" with no logo. These helpers make blank mean "unchanged":
 *  - a blank name never replaces a saved name;
 *  - a missing logo never replaces a saved logo, unless the admin
 *    explicitly removed it (`logoRemoved: true`, set only by the
 *    Settings "Remove logo" button).
 */
export function preserveSchoolBranding(
  previous: SchoolInfo | null | undefined,
  next: SchoolInfo | null | undefined,
): SchoolInfo {
  const prev: SchoolInfo = previous ?? { name: "", address: "", phone: "", email: "" };
  const incoming: SchoolInfo = next ?? { name: "", address: "", phone: "", email: "" };
  const school: SchoolInfo = { ...incoming };
  if (!school.name?.trim() && prev.name?.trim()) school.name = prev.name;
  if (school.logoFileId) {
    school.logoRemoved = false;
  } else if (prev.logoFileId && !incoming.logoRemoved) {
    school.logoFileId = prev.logoFileId;
    school.logoRemoved = false;
  }
  return school;
}

/** Apply {@link preserveSchoolBranding} to a whole workspace state. */
export function withPreservedBranding(
  previous: AppState | null | undefined,
  next: AppState,
): AppState {
  if (!previous) return next;
  const school = preserveSchoolBranding(previous.school, next.school);
  return school === next.school ? next : { ...next, school };
}

/**
 * The school's official name lives on the `schools` row (set when the
 * school is created/invited); the workspace copy starts empty. Fill a
 * blank workspace name from the official one so invited staff see the
 * school name even before an admin saves Settings.
 */
export function withOfficialSchoolName(
  state: AppState,
  officialName: string | null | undefined,
): AppState {
  if (state.school?.name?.trim() || !officialName?.trim()) return state;
  return { ...state, school: { ...state.school, name: officialName.trim() } };
}
