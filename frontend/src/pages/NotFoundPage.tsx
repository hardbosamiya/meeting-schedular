import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <section className="mx-auto max-w-xl px-4 py-24 text-center">
      <h1 className="text-2xl font-bold text-brand-navy">Page not found</h1>
      <p className="mt-3 text-slate-600">The page you are looking for does not exist.</p>
      <Link to="/" className="mt-6 inline-block rounded-lg bg-brand-navy px-5 py-2.5 font-medium text-white hover:bg-brand-navy-dark">
        Go to home page
      </Link>
    </section>
  );
}
