import {
  BrainCircuit,
  Briefcase,
  ChartScatter,
  Cpu,
  FlaskConical,
  Handshake,
  Layers,
  Megaphone,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

/** Icons the administrator can assign to a domain (stored by name in the database). */
const ICONS: Record<string, LucideIcon> = {
  BrainCircuit,
  ChartScatter,
  Layers,
  FlaskConical,
  Megaphone,
  Handshake,
  Cpu,
  Sparkles,
  Briefcase,
};

export function DomainIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? Briefcase;
  return <Icon className={className} aria-hidden />;
}
