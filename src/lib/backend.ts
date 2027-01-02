import type { AppState } from "./types";
import {
  postgresAdminDeleteSchool,
  postgresAdminListApplications,
  postgresAdminListSchools,
  postgresAdminSetSchoolStatus,
  postgresAdminUpdateSubscription,
  postgresAdminReviewApplication,
  postgresAcceptInvitation,
  postgresAcceptInvite,
  postgresCreateInvitation,
  postgresCreateInvite,
  postgresCreateSchoolAdminInvitation,
  postgresInvitationPreview,
  postgresInvitePreview,
  postgresListInvitations,
  postgresListInvites,
  postgresRevokeInvite,
  postgresResendInvitation,
  postgresRevokeInvitation,
  postgresRequestPasswordReset,
  postgresResendVerification,
  postgresResetPassword,
  postgresVerifyEmail,
  postgresChangePassword,
  postgresExtractResults,
  postgresLoadSchoolData,
  postgresSaveSchoolData,
  postgresSignIn,
  postgresSignOut,
  postgresSignUp,
  postgresSignupStatus,
  postgresAdminEnterSchool,
  postgresAdminExitSchool,
  postgresAdminSetSchoolLock,
  postgresCreateBackup,
  postgresDeleteFile,
  postgresDownloadBackup,
  postgresDownloadFile,
  postgresListBackups,
  postgresListFiles,
  postgresMySchoolUserCount,
  postgresListSchoolUsers,
  postgresAdminResetPassword,
  postgresCurrentSession,
  postgresRemoveSchoolUser,
  postgresSetSchoolUserLock,
  postgresUploadFile,
  postgresQueueAbsenceSms,
  postgresQueueExamSms,
  postgresQueueInvoiceReminders,
  postgresQueueHomeworkMessages,
  postgresQueueQuranLessonMessages,
  postgresAdminSetSchoolType,
  postgresRestoreBackup,
  postgresRestoreBackupFile,
  postgresSmsQueueStats,
  postgresSendTestSms,
  postgresListActivityLog,
  postgresListAnnouncements,
  postgresCreateAnnouncement,
  postgresDeleteAnnouncement,
  postgresImportMobileMoneySms,
  postgresListMobileMoney,
  postgresConfirmMobileMoney,
  postgresCategorizeMobileMoney,
  postgresIgnoreMobileMoney,
  postgresSetMobileMoneyThreshold,
  postgresClassifyMobileMoney,
  postgresUpdateMoneyNotification,
  postgresSaveMobileMoneyPayee,
  postgresDeleteMobileMoneyPayee,
  postgresDeleteScopeRule,
  postgresCreateSmsDevice,
  postgresListSmsDevices,
  postgresRevokeSmsDevice,
  type ApplicationRow,
  type BackupRow,
  type ExtractedResultRow,
  type InvitationPreview,
  type InvitationRow,
  type InvitePreview,
  type InviteRole,
  type InviteRow,
  type PlatformSchoolRow,
  type SchoolUserRow,
  type UploadedFileRow,
  type LoadResult,
  type SaveResult,
} from "./backend.server";

const SESSION_KEY = "saafi-postgres-user-v1";
export interface AuthUser {
  id: string;
  email: string;
  user_metadata?: Record<string, unknown>;
}
export interface AuthSession {
  user: AuthUser;
}
export type {
  ApplicationRow,
  ExtractedResultRow,
  InvitationPreview,
  InvitationRow,
  InvitePreview,
  InviteRole,
  InviteRow,
  PlatformSchoolRow,
  SchoolUserRow,
  UploadedFileRow,
  LoadResult,
  SaveResult,
};
export const backendConfigured = true;
export const backendSetupMessage =
  "PostgreSQL setup required. Add DATABASE_URL to .env and run schema.sql, multi_school.sql, hardening.sql, advanced_features.sql and student_subscriptions.sql in order.";

export function getAuthSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}
function saveAuthSession(session: AuthSession | null) {
  if (typeof window === "undefined") return;
  if (session) window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else window.localStorage.removeItem(SESSION_KEY);
}
/** Phase 28: signup asks for a self-chosen username — no email. */
export async function createAccount(
  username: string,
  password: string,
  fullName: string,
  schoolName: string,
) {
  return postgresSignUp({ data: { username, password, fullName, schoolName } });
}
/** Phase 18: is public self-service signup open? Closed unless SIGNUP_ENABLED=true. */
export async function getSignupStatus(): Promise<{ enabled: boolean }> {
  return postgresSignupStatus();
}
/** Phase 7 (item 14a): sign in with username + password only (never email). */
export async function loginAccount(username: string, password: string): Promise<AuthSession> {
  const session = await postgresSignIn({ data: { username, password } });
  saveAuthSession(session);
  return session;
}
export async function logoutAccount() {
  try {
    await postgresSignOut();
  } finally {
    saveAuthSession(null);
  }
}
/** Forget the browser-side login without calling the server (the server session is already gone). */
export function forgetAuthSession() {
  saveAuthSession(null);
}
/**
 * Phase 29: ask the server who the cookie session really belongs to and
 * overwrite the browser copy. Kills stale-role UI (previous admin's
 * localStorage session on the same browser, role changed after sign-in).
 * Throws the server's auth error when there is no valid session.
 */
export async function refreshAuthSession(): Promise<AuthSession> {
  const session = await postgresCurrentSession();
  saveAuthSession(session);
  return session;
}
export async function loadSchoolData(): Promise<LoadResult> {
  return postgresLoadSchoolData();
}
export async function saveSchoolData(state: AppState, baseVersion: number): Promise<SaveResult> {
  return postgresSaveSchoolData({ data: { state, baseVersion } });
}
export async function changePassword(currentPassword: string, newPassword: string) {
  return postgresChangePassword({ data: { currentPassword, newPassword } });
}
export async function listApplications(): Promise<ApplicationRow[]> {
  return postgresAdminListApplications();
}
export async function reviewApplication(
  schoolId: string,
  decision: "approve" | "reject",
  note?: string,
) {
  return postgresAdminReviewApplication({
    data: { schoolId, decision, ...(note ? { note } : {}) },
  });
}

export async function verifyEmail(token: string) {
  return postgresVerifyEmail({ data: { token } });
}
export async function requestPasswordReset(email: string) {
  return postgresRequestPasswordReset({ data: { email } });
}
export async function resendVerification(email: string) {
  return postgresResendVerification({ data: { email } });
}
export async function resetPassword(token: string, newPassword: string) {
  return postgresResetPassword({ data: { token, newPassword } });
}
export async function listInvitations(): Promise<InvitationRow[]> {
  return postgresListInvitations();
}
/** Phase 28: link-only invitation — no email is entered, only the link is copied. */
export async function createInvitation(
  role: "teacher" | "cashier" | "parent" | "student" | "school_admin",
  studentIds: string[] = [],
  classIds: string[] = [],
) {
  return postgresCreateInvitation({
    data: {
      role,
      ...(role === "parent" || role === "student" ? { studentIds } : {}),
      ...(role === "teacher" ? { classIds } : {}),
    },
  });
}
export async function acceptInvitation(
  token: string,
  fullName?: string,
  password?: string,
  username?: string,
) {
  return postgresAcceptInvitation({
    data: {
      token,
      ...(fullName ? { fullName } : {}),
      ...(password ? { password } : {}),
      ...(username ? { username } : {}),
    },
  });
}

export async function getInvitationPreview(token: string): Promise<InvitationPreview> {
  return postgresInvitationPreview({ data: { token } });
}

export async function revokeInvitation(id: string) {
  return postgresRevokeInvitation({ data: { id } });
}

export async function resendInvitation(id: string) {
  return postgresResendInvitation({ data: { id } });
}

export async function createSchoolAdminInvitation(schoolId: string) {
  return postgresCreateSchoolAdminInvitation({ data: { schoolId } });
}

/** Phase 18/28: create a single-use invitation link. No email is entered
 *  or sent — the admin only copies the link. */
export async function createInvite(role: InviteRole, schoolName?: string, schoolType?: string) {
  return postgresCreateInvite({
    data: { role, ...(schoolName ? { schoolName } : {}), ...(schoolType ? { schoolType } : {}) },
  });
}
export async function setPlatformSchoolType(schoolId: string, type: string) {
  return postgresAdminSetSchoolType({ data: { schoolId, type } });
}

export async function listInvites(): Promise<InviteRow[]> {
  return postgresListInvites();
}

export async function getInvitePreview(token: string): Promise<InvitePreview> {
  return postgresInvitePreview({ data: { token } });
}

export async function acceptInvite(
  token: string,
  fullName?: string,
  password?: string,
  username?: string,
) {
  return postgresAcceptInvite({
    data: {
      token,
      ...(fullName ? { fullName } : {}),
      ...(password ? { password } : {}),
      ...(username ? { username } : {}),
    },
  });
}

export async function revokeInvite(id: string) {
  return postgresRevokeInvite({ data: { id } });
}

export async function listPlatformSchools(): Promise<PlatformSchoolRow[]> {
  return postgresAdminListSchools();
}
export async function setPlatformSchoolStatus(schoolId: string, status: "active" | "suspended") {
  return postgresAdminSetSchoolStatus({ data: { schoolId, status } });
}
/** Phase 27: permanently delete a school (super admin only). The exact
 *  school name must be typed as confirmation; the server re-checks it. */
export async function deletePlatformSchool(schoolId: string, confirmName: string) {
  return postgresAdminDeleteSchool({ data: { schoolId, confirmName } });
}
export type SubscriptionUpdate = {
  schoolId: string;
  plan: "trial" | "basic" | "standard" | "premium" | "custom";
  billingCycle: "monthly" | "yearly" | "free";
  status: "trial" | "active" | "past_due" | "cancelled" | "suspended";
  endsAt: string | null;
  amount: number;
  currency: string;
  studentLimit: number;
  staffLimit: number;
  notes?: string;
};
export async function updatePlatformSubscription(data: SubscriptionUpdate) {
  return postgresAdminUpdateSubscription({ data });
}

/** Phase 7 (item 14b): lock or unlock a school (super admin only). */
export async function setSchoolLock(schoolId: string, locked: boolean) {
  return postgresAdminSetSchoolLock({ data: { schoolId, locked } });
}

/** Phase 7 (item 9): enter a school as super admin; exit again afterwards. */
export async function enterSchool(schoolId: string) {
  return postgresAdminEnterSchool({ data: { schoolId } });
}
export async function exitSchool() {
  return postgresAdminExitSchool();
}

/** Phase 7 (item 9): user count of the caller's own school. */
export async function mySchoolUserCount(): Promise<{ active: number; total: number }> {
  return postgresMySchoolUserCount();
}

/** Phase 8 (feature 5): users of the caller's school — or every school's
 *  users when the caller is a super admin. Passwords are never included. */
export async function listSchoolUsers(): Promise<SchoolUserRow[]> {
  return postgresListSchoolUsers();
}

/** Phase 8 (feature 5): an admin sets a new temporary password for a user.
 *  The new password is hashed on the server and never returned. */
export async function adminResetPassword(userId: string, newPassword: string) {
  return postgresAdminResetPassword({ data: { userId, newPassword } });
}

/** Phase 29: remove a user from the school (membership only; the account
 *  is kept and can be re-invited). School/super admin only, server-checked. */
export async function removeSchoolUser(userId: string, schoolId?: string) {
  return postgresRemoveSchoolUser({ data: { userId, schoolId } });
}

/** Phase 38: lock/unlock a user in this school only (membership-level).
 *  Locked: cannot sign in to this school, existing session loses it at
 *  once; data and other schools untouched. School/super admin only. */
export async function setSchoolUserLock(userId: string, locked: boolean, schoolId?: string) {
  return postgresSetSchoolUserLock({ data: { userId, schoolId, locked } });
}

/** Phase 7 (item 6): real file uploads — bytes go to the server disk. */
export async function uploadFile(input: {
  name: string;
  mime: string;
  data: string;
  category: string;
  studentId?: string | null;
}): Promise<UploadedFileRow> {
  return postgresUploadFile({ data: input });
}
export async function listFiles(): Promise<UploadedFileRow[]> {
  return postgresListFiles();
}
export async function downloadFile(
  id: string,
): Promise<{ name: string; mime: string; data: string }> {
  return postgresDownloadFile({ data: { id } });
}
export async function deleteFile(id: string) {
  return postgresDeleteFile({ data: { id } });
}

/** Reads a result sheet with AI. Nothing is saved; the teacher reviews the rows first. */
export async function extractResults(input: {
  mime: string;
  data: string;
  subject: string;
  className: string;
  maxMarks: number;
}): Promise<ExtractedResultRow[]> {
  const result = await postgresExtractResults({ data: input });
  return result.rows;
}

/* ---------------- Phase 13: automatic SMS (textbee) ---------------- */

/** Queue absence SMS for the students just marked absent (textbee only; manual = no-op). */
export async function queueAbsenceSms(input: {
  date: string;
  classId: string;
  studentIds: string[];
}) {
  return postgresQueueAbsenceSms({ data: input });
}

/** Queue exam-result messages (textbee SMS or WhatsApp template; manual = no-op).
 *  `detail` is the marks summary used as the template's {{3}}. */
export async function queueExamSms(input: {
  examKey: string;
  items: { studentId: string; body: string; detail?: string }[];
}) {
  return postgresQueueExamSms({ data: input });
}

/** Queue this month's invoice reminders (textbee SMS or WhatsApp template;
 *  idempotent per month). `detail` is the balance used as {{3}}. */
export async function queueInvoiceReminders(input: {
  month: string;
  items?: { studentId: string; body: string; detail?: string }[];
}) {
  return postgresQueueInvoiceReminders({ data: input });
}

/** Queue homework notices for students marked not-submitted (manual = no-op). */
export async function queueHomeworkMessages(input: { assignmentId: string; studentIds: string[] }) {
  return postgresQueueHomeworkMessages({ data: input });
}
export async function queueQuranLessonMessages(input: { date: string; studentIds: string[] }) {
  return postgresQueueQuranLessonMessages({ data: input });
}

/** SMS queue status for Settings (admin only). */
export async function smsQueueStats() {
  return postgresSmsQueueStats();
}
export type { SmsQueueStats } from "./backend.server";

/** Send one test SMS through the configured gateway (admin only). */
export async function sendTestSms(input: { phone: string; message: string }) {
  return postgresSendTestSms({ data: input });
}

/* ---------------- Phase 14: Backup & Restore ---------------- */

export type { BackupRow } from "./backend.server";

/** This school's automatic backups, newest first (admin only). */
export async function listBackups(): Promise<BackupRow[]> {
  return postgresListBackups();
}

/** Take a backup of the current workspace right now (admin only). */
export async function createBackup(): Promise<BackupRow> {
  return postgresCreateBackup();
}

/** Download one backup as a JSON file (admin only). */
export async function downloadBackup(
  id: string,
): Promise<{ name: string; mime: string; data: string }> {
  return postgresDownloadBackup({ data: { id } });
}

/** Restore the workspace from one of this school's backups (admin only). */
export async function restoreBackup(id: string) {
  return postgresRestoreBackup({ data: { id } });
}

/** Restore the workspace from a downloaded backup file's JSON text (admin only). */
export async function restoreBackupFile(file: string) {
  return postgresRestoreBackupFile({ data: { file } });
}

/* ------------------- Phase 19: activity log, announcements ------------------- */

export type { ActivityLogRow, AnnouncementRow } from "./backend.server";

/** Activity log — who did what (school admin only). */
export async function listActivityLog(search = "") {
  return postgresListActivityLog({ data: { search } });
}

/** Announcements targeted at this user (all / teachers / their class). */
export async function listAnnouncements() {
  return postgresListAnnouncements();
}

export async function createAnnouncement(input: {
  title: string;
  body: string;
  audience: "all" | "teachers" | "class";
  classId?: string | null;
  priority?: "normal" | "high";
  pinned?: boolean;
  expiresAt?: string | null;
}) {
  return postgresCreateAnnouncement({ data: input });
}

export async function deleteAnnouncement(id: string) {
  return postgresDeleteAnnouncement({ data: { id } });
}

/* ------------- Phase 20: mobile-money SMS reconciliation ------------- */

export type {
  SmsDeviceRow,
  MobileMoneyImportResult,
  MobileMoneyOverview,
  MobileMoneyRow,
  MobileMoneyStatus,
  MoneyNotification,
  PayeeRow,
} from "./backend.server";

/** Paste Zaad/eDahab/EVC SMS: exact matches mark invoices paid by themselves. */
export async function importMobileMoneySms(text: string) {
  return postgresImportMobileMoneySms({ data: { text } });
}

export async function listMobileMoney() {
  return postgresListMobileMoney();
}

/** Confirm an ambiguous SMS against a chosen invoice (amountUsd for SLSH). */
export async function confirmMobileMoney(id: string, invoiceId: string, amountUsd?: number) {
  return postgresConfirmMobileMoney({ data: { id, invoiceId, amountUsd } });
}

export async function ignoreMobileMoney(id: string) {
  return postgresIgnoreMobileMoney({ data: { id } });
}

/** Categorize outgoing money; salary + employee ticks payroll. */
export async function categorizeMobileMoney(
  id: string,
  category: "salary" | "rent" | "electricity" | "water" | "internet" | "transport" | "other",
  employeeId?: string,
) {
  return postgresCategorizeMobileMoney({ data: { id, category, employeeId } });
}

export async function setMobileMoneyThreshold(thresholdUsd: number | null) {
  return postgresSetMobileMoneyThreshold({ data: { thresholdUsd } });
}

/* Phase 30: school/personal classification, notifications, payees. */
export async function classifyMobileMoney(input: {
  id?: string | undefined;
  phone?: string | undefined;
  scope: "school" | "personal";
  remember?: boolean;
}) {
  return postgresClassifyMobileMoney({ data: input });
}

export async function updateMoneyNotification(id: string, status: "read" | "dismissed") {
  return postgresUpdateMoneyNotification({ data: { id, status } });
}

export async function saveMobileMoneyPayee(input: {
  id?: string | undefined;
  name: string;
  phone: string;
  category: "salary" | "rent" | "electricity" | "water" | "internet" | "transport" | "other";
  expectedAmount?: number | null;
  dayOfMonth?: number | null;
}) {
  return postgresSaveMobileMoneyPayee({ data: input });
}

export async function deleteMobileMoneyPayee(id: string) {
  return postgresDeleteMobileMoneyPayee({ data: { id } });
}

export async function deleteScopeRule(phone: string) {
  return postgresDeleteScopeRule({ data: { phone } });
}

/* Phase 23: Android app device tokens (SMS auto-forwarding). */
export async function createSmsDevice(name: string) {
  return postgresCreateSmsDevice({ data: { name } });
}
export async function listSmsDevices() {
  return postgresListSmsDevices();
}
export async function revokeSmsDevice(id: string) {
  return postgresRevokeSmsDevice({ data: { id } });
}
