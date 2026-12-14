export * from './staff.js';
export * from './catalog.js';
export * from './application.js';
export * from './scheduling.js';
export * from './evaluation.js';
export * from './system.js';

import { UserModel, SessionModel } from './staff.js';
import { DomainModel, AiFieldModel } from './catalog.js';
import { ApplicationModel, ResumeUploadModel } from './application.js';
import {
  InterviewBookingModel,
  SlotInventoryModel,
  InterviewerReservationModel,
  RotationStateModel,
} from './scheduling.js';
import { InterviewEvaluationModel } from './evaluation.js';
import {
  AccessTokenModel,
  IdempotencyKeyModel,
  RateLimitModel,
  EmailLogModel,
  AuditLogModel,
  SystemSettingsModel,
} from './system.js';

export const ALL_MODELS = [
  UserModel,
  SessionModel,
  DomainModel,
  AiFieldModel,
  ApplicationModel,
  ResumeUploadModel,
  InterviewBookingModel,
  SlotInventoryModel,
  InterviewerReservationModel,
  RotationStateModel,
  InterviewEvaluationModel,
  AccessTokenModel,
  IdempotencyKeyModel,
  RateLimitModel,
  EmailLogModel,
  AuditLogModel,
  SystemSettingsModel,
] as const;
