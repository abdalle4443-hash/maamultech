export function assertSubscriptionAllowsProvisioning(
  status: string,
  endsAt: Date | string | null,
  now = Date.now(),
): void {
  if (["suspended", "cancelled", "past_due"].includes(status)) {
    throw new Error(
      "This school's subscription does not allow new accounts. Contact the MaamulTech platform administrator.",
    );
  }
  if (endsAt) {
    const expiry = endsAt instanceof Date ? endsAt.getTime() : new Date(endsAt).getTime();
    if (!Number.isFinite(expiry) || expiry < now) {
      throw new Error(
        "This school's subscription has expired. Contact the MaamulTech platform administrator.",
      );
    }
  }
}

export function assertStudentLimit(currentCount: number, nextCount: number, limit: number): void {
  if (nextCount > currentCount && nextCount > limit) {
    throw new Error(
      `This school has reached its student limit (${limit}). Update the subscription before registering more students.`,
    );
  }
}

export function assertStaffLimit(activeAndPendingCount: number, limit: number): void {
  if (activeAndPendingCount >= limit) {
    throw new Error(
      `This school has reached its staff account limit (${limit}). Update the subscription to invite more staff.`,
    );
  }
}
