import logoUrl from '../assets/logo.jpg';

interface LogoProps {
  className?: string;
}

/** Official DATA VIDWAN logo. */
export function Logo({ className = 'h-10 w-auto' }: LogoProps) {
  return <img src={logoUrl} alt="DATA VIDWAN" className={className} width={826} height={376} decoding="async" />;
}
