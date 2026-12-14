/**
 * Seed catalogue of internship domains and "AI in my field" options.
 *
 * These are the values the database is seeded with. At runtime the database is
 * authoritative (domains can be deactivated or have their descriptions edited),
 * but slugs are stable identifiers and must never be renamed once data exists.
 */

export interface DomainSeed {
  slug: string;
  name: string;
  description: string;
  /** Lucide icon name used by the public website. */
  icon: string;
  /** Default number of interviewers that must be configured before booking opens. */
  requiredInterviewerCount: number;
}

export const INTERNSHIP_DOMAINS: readonly DomainSeed[] = [
  {
    slug: 'ai-ml',
    name: 'AI/ML',
    description: 'Build and evaluate machine learning models and intelligent systems.',
    icon: 'BrainCircuit',
    requiredInterviewerCount: 5,
  },
  {
    slug: 'data-science',
    name: 'Data Science',
    description: 'Turn raw data into insight through analysis, statistics and visualisation.',
    icon: 'ChartScatter',
    requiredInterviewerCount: 5,
  },
  {
    slug: 'full-stack-development',
    name: 'Full Stack Development',
    description: 'Design and ship complete web applications, from interface to database.',
    icon: 'Layers',
    requiredInterviewerCount: 3,
  },
  {
    slug: 'research-intern',
    name: 'Research Intern',
    description: 'Investigate open problems, review literature and run structured experiments.',
    icon: 'FlaskConical',
    requiredInterviewerCount: 5,
  },
  {
    slug: 'digital-marketing',
    name: 'Digital Marketing',
    description: 'Plan campaigns, create content and measure performance across digital channels.',
    icon: 'Megaphone',
    requiredInterviewerCount: 5,
  },
  {
    slug: 'bde',
    name: 'BDE',
    description: 'Business development: identify opportunities, engage clients and grow partnerships.',
    icon: 'Handshake',
    requiredInterviewerCount: 5,
  },
  {
    slug: 'iot',
    name: 'Internet of Things (IoT)',
    description: 'Connect sensors, devices and cloud services into working IoT solutions.',
    icon: 'Cpu',
    requiredInterviewerCount: 1,
  },
] as const;

/**
 * Pseudo-domain used only for interviewer eligibility of "AI in my field" applications.
 * It is not offered as an internship domain on the public form.
 */
export const AI_IN_MY_FIELD_DOMAIN: DomainSeed = {
  slug: 'ai-in-my-field',
  name: 'AI in my field',
  description: 'Applying artificial intelligence within the candidate’s own academic or professional field.',
  icon: 'Sparkles',
  requiredInterviewerCount: 5,
};

export interface AiFieldSeed {
  slug: string;
  name: string;
}

export const OTHER_FIELD_SLUG = 'other';

export const AI_FIELDS: readonly AiFieldSeed[] = [
  { slug: 'mechanical', name: 'Mechanical' },
  { slug: 'chemical', name: 'Chemical' },
  { slug: 'pharmaceutical', name: 'Pharmaceutical' },
  { slug: 'computer-and-it', name: 'Computer and IT' },
  { slug: 'electrical-and-electronics', name: 'Electrical and Electronics' },
  { slug: 'civil', name: 'Civil' },
  { slug: 'finance-and-accounting', name: 'Finance and Accounting' },
  { slug: 'management-and-marketing', name: 'Management and Marketing' },
  { slug: 'biotechnology-and-biomedical', name: 'Biotechnology and Biomedical' },
  { slug: OTHER_FIELD_SLUG, name: 'Other' },
] as const;
