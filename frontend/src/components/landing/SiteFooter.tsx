import { Link } from 'react-router-dom';
import { Mail, MapPin, Phone } from 'lucide-react';
import { Logo } from '../Logo';
import { NAV_LINKS } from './SiteHeader';
import { usePublicSettings } from '../../services/publicApi';

export function SiteFooter() {
  const { data: settings } = usePublicSettings();

  return (
    <footer id="contact" className="scroll-mt-20 border-t border-slate-200 bg-slate-50">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-2 lg:grid-cols-4 lg:px-8">
        <div className="lg:col-span-1">
          <Logo className="h-11 w-auto" />
          <p className="mt-4 text-sm leading-relaxed text-slate-600">
            Internships with practical, real-world projects. Applying and booking an interview are free.
          </p>
        </div>

        <nav aria-label="Quick links">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-brand-navy">Quick links</h2>
          <ul className="mt-4 space-y-2 text-sm">
            {NAV_LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} className="text-slate-600 hover:text-brand-navy">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-brand-navy">Contact</h2>
          <ul className="mt-4 space-y-3 text-sm text-slate-600">
            {settings?.companyEmail && (
              <li className="flex gap-2">
                <Mail className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden />
                <a href={`mailto:${settings.companyEmail}`} className="hover:text-brand-navy">
                  {settings.companyEmail}
                </a>
              </li>
            )}
            {settings?.companyPhone && (
              <li className="flex gap-2">
                <Phone className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden />
                <a href={`tel:${settings.companyPhone.replace(/\s/g, '')}`} className="hover:text-brand-navy">
                  {settings.companyPhone}
                </a>
              </li>
            )}
            {!settings?.companyEmail && !settings?.companyPhone && <li>Contact details will be published soon.</li>}
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-brand-navy">Office</h2>
          {settings?.officeAddress ? (
            <address className="mt-4 flex gap-2 text-sm not-italic leading-relaxed text-slate-600">
              <MapPin className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden />
              <span>
                {settings.officeAddress}
                {settings.officeMapUrl && (
                  <>
                    <br />
                    <a
                      href={settings.officeMapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-brand-blue hover:underline"
                    >
                      View on Google Maps
                    </a>
                  </>
                )}
              </span>
            </address>
          ) : (
            <p className="mt-4 text-sm text-slate-600">Office address will be published soon.</p>
          )}
        </div>
      </div>

      <div className="border-t border-slate-200">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-sm text-slate-500 sm:px-6 lg:px-8">
          <span>
            © {new Date().getFullYear()} {settings?.companyName ?? 'DATA VIDWAN'}. All rights reserved.
          </span>
          <nav aria-label="Legal" className="flex gap-5">
            <Link to="/privacy" className="hover:text-brand-navy">
              Privacy policy
            </Link>
            <Link to="/terms" className="hover:text-brand-navy">
              Terms and conditions
            </Link>
            <Link to="/staff/login" className="hover:text-brand-navy">
              Staff login
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
