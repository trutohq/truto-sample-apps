// The year being wrapped: until mid-February that is still the one that just ended.
export const wrappedYear = (now = Date.now()) => new Date(now - 45 * 864e5).getUTCFullYear();
