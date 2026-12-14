import {
  ArrowRight,
  BrainCircuit,
  CalendarCheck,
  ChevronDown,
  Clock,
  FileText,
  Layers,
  MessagesSquare,
  Sparkles,
  Trophy,
  Cpu,
  Megaphone,
} from 'lucide-react';
import { DomainIcon } from '../components/DomainIcon';
import { useApplyModal } from '../features/apply/ApplyModalContext';
import { usePublicDomains, usePublicFields, usePublicSettings } from '../services/publicApi';

function SectionHeading({ eyebrow, title, intro }: { eyebrow: string; title: string; intro?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold uppercase tracking-wider text-brand-teal">{eyebrow}</p>
      <h2 className="mt-2 text-3xl font-bold tracking-tight text-brand-navy sm:text-4xl">{title}</h2>
      {intro && <p className="mt-4 text-lg leading-relaxed text-slate-600">{intro}</p>}
    </div>
  );
}

function Hero() {
  const { openApply } = useApplyModal();
  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-brand-mist to-white">
      <div aria-hidden className="pointer-events-none absolute -right-32 -top-32 size-[28rem] rounded-full bg-brand-green/10 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -left-24 top-40 size-72 rounded-full bg-brand-blue/10 blur-3xl" />
      <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 py-16 sm:px-6 sm:py-20 lg:grid-cols-2 lg:px-8 lg:py-24">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-sm font-medium text-brand-slate shadow-sm ring-1 ring-slate-200">
            <Sparkles className="size-4 text-brand-green" aria-hidden /> Internship applications are open
          </p>
          <h1 className="mt-6 text-4xl font-extrabold leading-tight tracking-tight text-brand-navy sm:text-5xl lg:text-[3.4rem]">
            Build Your Future with <span className="bg-gradient-to-r from-brand-blue to-brand-teal bg-clip-text text-transparent">DATA VIDWAN</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-slate-600">
            Gain practical experience, work on real-world projects and develop industry-ready skills through our internship
            opportunities.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => openApply()}
              className="inline-flex items-center gap-2 rounded-xl bg-brand-navy px-6 py-3.5 font-semibold text-white shadow-md transition hover:bg-brand-navy-dark"
            >
              Apply Now <ArrowRight className="size-5" aria-hidden />
            </button>
            <a
              href="#opportunities"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3.5 font-semibold text-brand-navy transition hover:border-brand-blue hover:text-brand-blue"
            >
              Explore Opportunities
            </a>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
            <li className="flex items-center gap-2"><CalendarCheck className="size-4 text-brand-teal" aria-hidden /> Book your interview online</li>
            <li className="flex items-center gap-2"><Clock className="size-4 text-brand-teal" aria-hidden /> 30-minute interviews</li>
            <li className="flex items-center gap-2"><Trophy className="size-4 text-brand-teal" aria-hidden /> Free to apply</li>
          </ul>
        </div>

        <div aria-hidden className="relative mx-auto mb-16 w-full max-w-md lg:max-w-none">
          <div className="grid grid-cols-2 gap-4 sm:gap-5">
            {[
              { Icon: BrainCircuit, label: 'AI/ML', tone: 'from-brand-navy to-brand-blue' },
              { Icon: Layers, label: 'Full Stack', tone: 'from-brand-blue to-brand-teal' },
              { Icon: Cpu, label: 'IoT', tone: 'from-brand-slate to-brand-teal' },
              { Icon: Megaphone, label: 'Digital Marketing', tone: 'from-brand-teal to-brand-green' },
            ].map(({ Icon, label, tone }, i) => (
              <div key={label} className={`rounded-2xl bg-white p-5 shadow-lg ring-1 ring-slate-100 ${i % 2 ? 'translate-y-6' : ''}`}>
                <div className={`flex size-12 items-center justify-center rounded-xl bg-gradient-to-br ${tone} text-white`}>
                  <Icon className="size-6" />
                </div>
                <p className="mt-4 font-semibold text-brand-navy">{label}</p>
                <div className="mt-3 h-2 w-3/4 rounded-full bg-slate-100" />
                <div className="mt-2 h-2 w-1/2 rounded-full bg-slate-100" />
              </div>
            ))}
          </div>
          <div className="absolute -bottom-16 left-1/2 flex w-64 -translate-x-1/2 items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-xl ring-1 ring-slate-100">
            <div className="flex size-10 items-center justify-center rounded-full bg-brand-green/15 text-brand-green">
              <CalendarCheck className="size-5" />
            </div>
            <div className="text-sm">
              <p className="font-semibold text-brand-navy">Interview slots</p>
              <p className="text-slate-500">Monday – Friday</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function About() {
  const { data } = usePublicSettings();
  return (
    <section id="about" className="scroll-mt-20 py-20">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <SectionHeading eyebrow="About us" title={data?.about.heading ?? 'About DATA VIDWAN'} />
        <div className="mt-8 whitespace-pre-line text-center text-lg leading-relaxed text-slate-600">
          {data ? data.about.body : <span className="inline-block h-24 w-full animate-pulse rounded-xl bg-slate-100" />}
        </div>
      </div>
    </section>
  );
}

function Opportunities() {
  const { openApply } = useApplyModal();
  const domains = usePublicDomains();
  return (
    <section id="opportunities" className="scroll-mt-20 bg-slate-50 py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow="Internship opportunities"
          title="Choose the domains that interest you"
          intro="Select one domain or several in a single application. Your interview covers all of your selections."
        />
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {domains.isPending &&
            Array.from({ length: 7 }, (_, i) => <div key={i} className="h-56 animate-pulse rounded-2xl bg-white ring-1 ring-slate-200" />)}
          {domains.isError && (
            <p className="col-span-full text-center text-red-700" role="alert">
              Internship domains could not be loaded. Please refresh the page.
            </p>
          )}
          {domains.data?.map((d) => (
            <article
              key={d.slug}
              className="group flex flex-col rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="flex size-12 items-center justify-center rounded-xl bg-gradient-to-br from-brand-blue to-brand-green text-white">
                <DomainIcon name={d.icon} className="size-6" />
              </div>
              <h3 className="mt-5 text-lg font-bold text-brand-navy">{d.name}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">{d.description}</p>
              <button
                type="button"
                onClick={() => openApply({ tab: 'internship_domain', domainSlug: d.slug })}
                className="mt-5 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-brand-blue hover:text-brand-navy"
                aria-label={`Apply now for ${d.name}`}
              >
                Apply Now <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden />
              </button>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function AiInMyField() {
  const { openApply } = useApplyModal();
  const fields = usePublicFields();
  return (
    <section className="py-20">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-brand-teal">AI in my field</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-brand-navy sm:text-4xl">
            Artificial intelligence is changing every discipline
          </h2>
          <p className="mt-5 text-lg leading-relaxed text-slate-600">
            You do not need to be a computer science student to work with AI. Engineers use it to predict equipment
            failures and optimise designs, pharmaceutical and biotechnology teams use it to analyse experimental data,
            finance professionals use it to detect anomalies and forecast trends, and marketers use it to understand
            customers.
          </p>
          <p className="mt-4 text-lg leading-relaxed text-slate-600">
            This track is for students and professionals who want to explore how AI can be applied in their own
            academic or professional field.
          </p>
          <button
            type="button"
            onClick={() => openApply({ tab: 'ai_in_my_field' })}
            className="mt-8 inline-flex items-center gap-2 rounded-xl bg-brand-navy px-6 py-3.5 font-semibold text-white shadow-md transition hover:bg-brand-navy-dark"
          >
            Apply Now <ArrowRight className="size-5" aria-hidden />
          </button>
        </div>
        <div className="rounded-3xl bg-gradient-to-br from-brand-navy to-brand-slate p-8 text-white shadow-xl">
          <p className="text-sm font-semibold uppercase tracking-wider text-brand-green">Fields you can apply from</p>
          <ul className="mt-6 flex flex-wrap gap-2.5">
            {(fields.data ?? []).map((f) => (
              <li key={f.slug} className="rounded-full bg-white/10 px-4 py-2 text-sm font-medium ring-1 ring-white/20">
                {f.name}
              </li>
            ))}
            {fields.isPending && Array.from({ length: 8 }, (_, i) => <li key={i} className="h-9 w-28 animate-pulse rounded-full bg-white/10" />)}
          </ul>
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  { Icon: FileText, title: 'Submit application', text: 'Choose your domains or field, fill in your details and upload your resume.' },
  { Icon: CalendarCheck, title: 'Choose interview slot', text: 'Pick online or offline mode and a weekday slot from tomorrow up to a week ahead.' },
  { Icon: MessagesSquare, title: 'Attend interview', text: 'Meet your interviewer for a 30-minute one-to-one conversation.' },
  { Icon: Trophy, title: 'Complete the recruitment process', text: 'Our team reviews your interview and contacts you about the next steps.' },
];

function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 bg-slate-50 py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeading eyebrow="How it works" title="Four simple steps" />
        <ol className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(({ Icon, title, text }, i) => (
            <li key={title} className="relative rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
              <span className="absolute right-5 top-5 text-4xl font-extrabold text-slate-100" aria-hidden>
                {i + 1}
              </span>
              <div className="flex size-12 items-center justify-center rounded-xl bg-brand-mist text-brand-navy">
                <Icon className="size-6" aria-hidden />
              </div>
              <h3 className="mt-5 font-bold text-brand-navy">
                <span className="sr-only">Step {i + 1}: </span>
                {title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Faq() {
  const { data } = usePublicSettings();
  if (!data || data.faqs.length === 0) return null;
  return (
    <section className="py-20">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <SectionHeading eyebrow="FAQ" title="Frequently asked questions" />
        <div className="mt-10 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
          {data.faqs.map((f) => (
            <details key={f.question} className="group px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-brand-navy">
                {f.question}
                <ChevronDown className="size-5 shrink-0 text-slate-400 transition group-open:rotate-180" aria-hidden />
              </summary>
              <p className="mt-3 leading-relaxed text-slate-600">{f.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  const { openApply } = useApplyModal();
  return (
    <section className="px-4 pb-20 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col items-center gap-6 rounded-3xl bg-gradient-to-r from-brand-navy to-brand-blue px-6 py-12 text-center text-white sm:px-12">
        <h2 className="text-2xl font-bold sm:text-3xl">Ready to start?</h2>
        <p className="max-w-xl text-white/80">Apply in a few minutes and book your interview straight away.</p>
        <button
          type="button"
          onClick={() => openApply()}
          className="rounded-xl bg-white px-6 py-3.5 font-semibold text-brand-navy shadow-md transition hover:bg-brand-mist"
        >
          Apply Now
        </button>
      </div>
    </section>
  );
}

export function HomePage() {
  return (
    <>
      <Hero />
      <About />
      <Opportunities />
      <AiInMyField />
      <HowItWorks />
      <Faq />
      <FinalCta />
    </>
  );
}
