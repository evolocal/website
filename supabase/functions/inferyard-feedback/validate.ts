import {
  FEEDBACK_CATEGORIES as FEEDBACK_CATEGORY_LIST,
  FEEDBACK_MAX_BODY_BYTES,
  FEEDBACK_MAX_TICKETS_PER_HOUR,
  FEEDBACK_SOURCES as FEEDBACK_SOURCE_LIST,
  FEEDBACK_TICKET_SCHEMA_VERSION,
  parseFeedbackTicket,
  redactSecretString,
  sanitizeDiagnostics,
  sanitizeMultiline,
  sanitizeSingleLine,
  type FeedbackCategory,
  type FeedbackSource,
  type ValidFeedbackTicket,
} from "../_shared/contracts/feedback.ts";

export {
  FEEDBACK_MAX_BODY_BYTES as MAX_BODY_BYTES,
  FEEDBACK_MAX_TICKETS_PER_HOUR as MAX_TICKETS_PER_HOUR,
  FEEDBACK_TICKET_SCHEMA_VERSION as FEEDBACK_SCHEMA_VERSION,
  parseFeedbackTicket,
  redactSecretString,
  sanitizeDiagnostics,
  sanitizeMultiline,
  sanitizeSingleLine,
  type FeedbackCategory,
  type FeedbackSource,
  type ValidFeedbackTicket,
};

export const FEEDBACK_SOURCES = new Set(FEEDBACK_SOURCE_LIST);
export const FEEDBACK_CATEGORIES = new Set(FEEDBACK_CATEGORY_LIST);
