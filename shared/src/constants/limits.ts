/** Maximum resume size: 4 MB (4 × 1024 × 1024 bytes). */
export const RESUME_MAX_BYTES = 4 * 1024 * 1024;
export const RESUME_MIME_TYPE = 'application/pdf';
/** Every PDF file starts with these bytes: "%PDF-". */
export const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

export const NAME_MAX_LENGTH = 100;
export const EMAIL_MAX_LENGTH = 254;
export const ADDITIONAL_INFO_MAX_LENGTH = 2000;
export const CUSTOM_FIELD_MAX_LENGTH = 100;
export const FEEDBACK_MAX_LENGTH = 5000;
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** Header carrying the double-submit CSRF token on state-changing requests. */
export const CSRF_HEADER = 'x-csrf-token';
export const CSRF_COOKIE = 'dv_csrf';
export const IDEMPOTENCY_HEADER = 'idempotency-key';
