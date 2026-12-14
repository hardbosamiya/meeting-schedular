import { Outlet } from 'react-router-dom';
import { ApplyModalProvider } from '../features/apply/ApplyModalContext';
import { SiteHeader } from '../components/landing/SiteHeader';
import { SiteFooter } from '../components/landing/SiteFooter';

/** Public website shell: header with navigation, page content, footer, and the application modal. */
export function PublicLayout() {
  return (
    <ApplyModalProvider>
      <div id="top" className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow"
        >
          Skip to content
        </a>
        <SiteHeader />
        <main id="main" className="flex-1">
          <Outlet />
        </main>
        <SiteFooter />
      </div>
    </ApplyModalProvider>
  );
}
