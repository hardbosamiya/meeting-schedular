/**
 * Default editable website content inserted on first setup. Administrators can change
 * all of it. It deliberately contains no fees, stipends, durations, statistics or
 * selection guarantees.
 */

export const DEFAULT_FAQS = [
  {
    question: 'How do I apply?',
    answer:
      'Click Apply Now, choose your internship domains (you can select more than one) or your field under "AI in my field", fill in your details and upload your resume as a PDF.',
  },
  {
    question: 'Is there any fee to apply or book an interview?',
    answer: 'No. Applying and booking an interview are completely free.',
  },
  {
    question: 'How do I schedule my interview?',
    answer:
      'Right after you submit your application, a booking window opens where you choose online or offline mode, a date and a time slot. Interviews run Monday to Friday and can be booked from tomorrow up to seven days ahead.',
  },
  {
    question: 'How do online interviews work?',
    answer:
      'Your interviewer adds the meeting link before the interview. You will receive it by email and can also see it on your booking page.',
  },
  {
    question: 'Where are offline interviews held?',
    answer: 'At the DATA VIDWAN office. The address is shown when you choose offline mode and in your confirmation email.',
  },
  {
    question: 'What are the resume requirements?',
    answer: 'Upload a single PDF file of up to 4 MB.',
  },
  {
    question: 'Can I reschedule my interview?',
    answer:
      'Yes, once. Use the Manage Booking link in your confirmation email to choose a new slot before your interview starts.',
  },
  {
    question: 'Can I apply for more than one domain?',
    answer:
      'Yes. Select all the domains that interest you in a single application. You will attend one interview covering your selections.',
  },
];

export const DEFAULT_PRIVACY_POLICY = `# Privacy Policy (template)

This template must be reviewed and completed by DATA VIDWAN before publication.

## What we collect
When you apply for an internship we collect your name, email address, phone number, the domains or fields you select, any additional information you choose to provide, and your resume (PDF).

## Why we collect it
We use this information only to process your application, schedule and conduct your interview, and contact you about your application.

## How it is stored
Your data and resume are stored in a secured database. Resumes are never published at a public address and are accessible only to authorised DATA VIDWAN staff involved in recruitment.

## Interview assessments
Interview notes, marks and decisions are internal records used by DATA VIDWAN for recruitment.

## How long we keep it
Application data is retained for a configurable period (currently [RETENTION PERIOD] months after the application is closed) and then deleted.

## Your rights
You may ask us to correct or delete your data by contacting [COMPANY EMAIL].

## Contact
[COMPANY NAME], [OFFICE ADDRESS], [COMPANY EMAIL].
`;

export const DEFAULT_TERMS = `# Terms and Conditions (template)

This template must be reviewed and completed by DATA VIDWAN before publication.

1. Submitting an application or booking an interview is free of charge.
2. Submitting an application does not guarantee an interview outcome or an internship offer.
3. You must provide accurate information and a resume that belongs to you.
4. Each candidate may hold one active application at a time and may reschedule their interview once.
5. DATA VIDWAN may cancel or reschedule interviews when necessary and will inform you by email.
`;
