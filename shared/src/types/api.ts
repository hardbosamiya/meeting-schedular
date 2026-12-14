import type { ErrorCode } from '../constants/enums.js';

/** Envelope for every error response from the API. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    /** Field-level validation messages, keyed by dotted path. */
    fields?: Record<string, string>;
    requestId?: string;
  };
}

export interface PublicDomain {
  slug: string;
  name: string;
  description: string;
  icon: string;
}

export interface PublicField {
  slug: string;
  name: string;
}

export interface PublicSettings {
  companyName: string;
  companyEmail: string | null;
  companyPhone: string | null;
  officeAddress: string | null;
  officeMapUrl: string | null;
  offlineInterviewsEnabled: boolean;
  about: {
    heading: string;
    body: string;
    isPlaceholder: boolean;
  };
  faqs: { question: string; answer: string }[];
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
