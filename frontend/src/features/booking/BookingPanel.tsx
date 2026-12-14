import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Building2, CalendarDays, Clock, Loader2, MapPin, Monitor, RefreshCw } from 'lucide-react';
import type { AvailabilityResponse, BookingConfirmedResponse, CandidateDetailsResponse, InterviewMode, SlotAvailability } from '@dv/shared';
import { ApiError } from '../../services/api';
import { useAvailability, useBookingMutation } from '../../services/bookingApi';
import { usePublicSettings } from '../../services/publicApi';
import { formatDayMonth, formatLongDate, formatWeekday } from '../../utils/dates';

interface BookingPanelProps {
  details: CandidateDetailsResponse;
  kind: 'confirm' | 'reschedule';
  onBooked: (result: BookingConfirmedResponse) => void;
  onCancel?: () => void;
}

function seatText(slot: SlotAvailability): string {
  switch (slot.state) {
    case 'available':
      return slot.seatsAvailable === 1 ? '1 seat available' : `${slot.seatsAvailable} seats available`;
    case 'full':
      return 'Fully booked';
    case 'current':
      return 'Your current slot';
    default:
      return 'Unavailable for your selection';
  }
}

function dayHasSeats(day: AvailabilityResponse['days'][number]): boolean {
  return day.slots.some((s) => s.state === 'available');
}

/** Mode → date → slot picker with candidate-specific seat counts (all times IST). */
export function BookingPanel({ details, kind, onBooked, onCancel }: BookingPanelProps) {
  const availability = useAvailability();
  const settings = usePublicSettings();
  const mutation = useBookingMutation(kind);
  const [mode, setMode] = useState<InterviewMode | null>(kind === 'reschedule' ? (details.booking?.interviewMode ?? null) : null);
  const [date, setDate] = useState<string | null>(null);
  const [slotId, setSlotId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const data = availability.data;
  const offlineEnabled = data?.offlineInterviewsEnabled ?? false;

  // Pick the first date with free seats once availability arrives.
  useEffect(() => {
    if (!data || date) return;
    const first = data.days.find((d) => d.bookable && dayHasSeats(d));
    if (first) setDate(first.date);
  }, [data, date]);

  const day = useMemo(() => data?.days.find((d) => d.date === date) ?? null, [data, date]);
  const selectedSlot = day?.slots.find((s) => s.slotId === slotId) ?? null;

  // If a refresh makes the chosen slot unavailable, clear it.
  useEffect(() => {
    if (selectedSlot && selectedSlot.state !== 'available') setSlotId(null);
  }, [selectedSlot]);

  const submit = async () => {
    if (!mode || !date || !slotId) return;
    setError(null);
    try {
      const result = await mutation.mutateAsync({ date, slotId, mode });
      onBooked(result);
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'SLOT_FULL' || err.code === 'CONFLICT')) {
        setSlotId(null);
        void availability.refetch();
      }
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');
    }
  };

  if (availability.isPending) {
    return (
      <div className="space-y-3 py-4" aria-busy="true" aria-label="Loading available slots">
        <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
        <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
        <div className="h-40 animate-pulse rounded-xl bg-slate-100" />
      </div>
    );
  }
  if (availability.isError || !data) {
    return (
      <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700" role="alert">
        Available slots could not be loaded.{' '}
        <button type="button" className="font-semibold underline" onClick={() => availability.refetch()}>
          Try again
        </button>
      </div>
    );
  }
  if (!data.bookingOpen) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-900" role="status">
        <p className="font-semibold">Booking is not available yet</p>
        <p className="mt-1 text-sm">{data.closedReason}</p>
      </div>
    );
  }

  const periods: { id: 'morning' | 'afternoon'; label: string }[] = [
    { id: 'morning', label: 'Morning' },
    { id: 'afternoon', label: 'Afternoon' },
  ];

  return (
    <div className="space-y-6">
      {/* Interview mode */}
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-slate-700">
          Interview mode <span className="text-red-600" aria-hidden>*</span>
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            { id: 'online', label: 'Online', hint: 'Meeting link shared by your interviewer', Icon: Monitor, disabled: false },
            {
              id: 'offline',
              label: 'Offline (in person)',
              hint: offlineEnabled ? 'At the DATA VIDWAN office' : 'Not available yet',
              Icon: Building2,
              disabled: !offlineEnabled,
            },
          ] as const).map(({ id, label, hint, Icon, disabled }) => (
            <label
              key={id}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-blue/40 ${
                mode === id ? 'border-brand-navy bg-brand-mist ring-1 ring-brand-navy' : 'border-slate-300 hover:border-brand-blue'
              } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
            >
              <input
                type="radio"
                name="interview-mode"
                value={id}
                checked={mode === id}
                disabled={disabled}
                onChange={() => setMode(id)}
                className="sr-only"
              />
              <Icon className="mt-0.5 size-5 shrink-0 text-brand-blue" aria-hidden />
              <span>
                <span className="block font-semibold text-brand-navy">{label}</span>
                <span className="block text-sm text-slate-500">{hint}</span>
              </span>
            </label>
          ))}
        </div>
        {mode === 'offline' && settings.data?.officeAddress && (
          <p className="mt-3 flex gap-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            <MapPin className="mt-0.5 size-4 shrink-0 text-brand-blue" aria-hidden />
            <span>
              {settings.data.officeAddress}
              {settings.data.officeMapUrl && (
                <>
                  {' · '}
                  <a href={settings.data.officeMapUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-blue hover:underline">
                    View on Google Maps
                  </a>
                </>
              )}
            </span>
          </p>
        )}
      </fieldset>

      {/* Date */}
      <fieldset>
        <legend className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
          Date <span className="text-red-600" aria-hidden>*</span>
          <span className="font-normal text-slate-500">· times are Indian Standard Time (IST)</span>
        </legend>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-7" role="radiogroup" aria-label="Interview date">
          {data.days.map((d) => {
            const { day: dd, month } = formatDayMonth(d.date);
            const available = d.bookable && dayHasSeats(d);
            const selected = date === d.date;
            return (
              <button
                key={d.date}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`${formatLongDate(d.date)}${!d.bookable ? ', closed' : !available ? ', no seats available' : ''}`}
                disabled={!available}
                onClick={() => {
                  setDate(d.date);
                  setSlotId(null);
                }}
                className={`flex flex-col items-center rounded-xl border px-1 py-2.5 text-center transition ${
                  selected
                    ? 'border-brand-navy bg-brand-navy text-white'
                    : available
                      ? 'border-slate-300 bg-white text-slate-800 hover:border-brand-blue'
                      : 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                }`}
              >
                <span className="text-xs font-medium uppercase">{formatWeekday(d.date)}</span>
                <span className="text-lg font-bold leading-tight">{dd}</span>
                <span className="text-xs">{!d.bookable ? 'Closed' : !available ? 'Full' : month}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Slots */}
      {day && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-slate-700">
            Time slot on {formatLongDate(day.date)} <span className="text-red-600" aria-hidden>*</span>
          </legend>
          <div className="space-y-4">
            {periods.map((p) => (
              <div key={p.id}>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{p.label}</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label={`${p.label} slots`}>
                  {day.slots
                    .filter((s) => s.period === p.id)
                    .map((s) => {
                      const selectable = s.state === 'available';
                      const selected = slotId === s.slotId;
                      return (
                        <button
                          key={s.slotId}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={!selectable}
                          onClick={() => setSlotId(s.slotId)}
                          aria-label={`${s.label}, ${seatText(s)}`}
                          className={`rounded-xl border px-3 py-2.5 text-left transition ${
                            selected
                              ? 'border-brand-navy bg-brand-navy text-white'
                              : selectable
                                ? 'border-slate-300 bg-white hover:border-brand-blue'
                                : 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                          }`}
                        >
                          <span className="block text-sm font-semibold">{s.label.replace(' – ', '–')}</span>
                          <span
                            className={`block text-xs ${
                              selected ? 'text-white/80' : s.state === 'available' ? (s.seatsAvailable === 1 ? 'text-amber-700' : 'text-emerald-700') : ''
                            }`}
                          >
                            {seatText(s)}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">Lunch break 12:30 PM – 2:00 PM. Each interview lasts 30 minutes.</p>
        </fieldset>
      )}

      {/* Summary */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm" aria-live="polite">
        <p className="font-semibold text-brand-navy">Your selection</p>
        <ul className="mt-2 space-y-1 text-slate-700">
          <li className="flex items-center gap-2">
            <CalendarDays className="size-4 text-brand-blue" aria-hidden /> {date ? formatLongDate(date) : 'Choose a date'}
          </li>
          <li className="flex items-center gap-2">
            <Clock className="size-4 text-brand-blue" aria-hidden /> {selectedSlot ? `${selectedSlot.label} IST` : 'Choose a time slot'}
          </li>
          <li className="flex items-center gap-2">
            {mode === 'offline' ? <Building2 className="size-4 text-brand-blue" aria-hidden /> : <Monitor className="size-4 text-brand-blue" aria-hidden />}
            {mode ? (mode === 'online' ? 'Online interview' : 'Offline interview at the office') : 'Choose an interview mode'}
          </li>
        </ul>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {error}
            {availability.isFetching && (
              <span className="ml-2 inline-flex items-center gap-1 text-red-600">
                <RefreshCw className="size-3 animate-spin" aria-hidden /> Refreshing slots…
              </span>
            )}
          </span>
        </div>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-xl px-5 py-3 font-semibold text-slate-600 hover:bg-slate-100">
            Cancel
          </button>
        )}
        <button
          type="button"
          onClick={submit}
          disabled={!mode || !date || !slotId || mutation.isPending}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-navy px-6 py-3.5 font-semibold text-white shadow-sm transition hover:bg-brand-navy-dark disabled:cursor-not-allowed disabled:opacity-50"
        >
          {mutation.isPending && <Loader2 className="size-5 animate-spin" aria-hidden />}
          {kind === 'confirm' ? 'Confirm Booking' : 'Confirm New Time'}
        </button>
      </div>
    </div>
  );
}
