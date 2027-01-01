export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const API_PREFIX = '/api/v1';

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 5 * MINUTE;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 30 * SECOND;
export const OTP_MAX_PER_PHONE_PER_HOUR = 5;

export const ACCESS_TOKEN_TTL_MS = 15 * MINUTE;
export const REFRESH_TOKEN_TTL_MS = 30 * DAY;
/** The last rotated token still works this long, in case the response was lost in transit. */
export const REFRESH_GRACE_MS = 20 * SECOND;
export const REFRESH_HISTORY_LIMIT = 50;

export const ACCOUNT_DELETION_GRACE_MS = 30 * DAY;

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const FILE_URL_TTL_MS = 5 * MINUTE;
/** An uploaded file that is never attached to anything is deleted after this long. */
export const UNUSED_FILE_TTL_MS = DAY;
export const VISITOR_PHOTO_TTL_MS = 90 * DAY;

/** When the guard is asked to call the resident. */
export const VISIT_CALL_PROMPT_MS = 30 * SECOND;
export const VISIT_REQUEST_TTL_MS = 10 * MINUTE;
/** An approved visitor who has not come in by then needs a new approval. */
export const VISIT_APPROVAL_TTL_MS = 12 * HOUR;

export const PASSCODE_LENGTH = 6;
export const PASSCODE_MAX_VALIDITY_MS = 30 * DAY;

/** How long a resident can reopen a resolved or closed complaint. */
export const COMPLAINT_REOPEN_MS = 7 * DAY;

export const REFRESH_COOKIE = 'society_refresh';
export const CSRF_COOKIE = 'society_csrf';
export const CSRF_HEADER = 'x-csrf-token';
