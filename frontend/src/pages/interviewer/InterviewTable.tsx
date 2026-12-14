import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import type { InterviewListItem } from '@dv/shared';
import { Badge } from '../../components/ui';
import { formatLongDate } from '../../utils/dates';

/** Responsive interview list: a table on wide screens and cards on phones. */
export function InterviewTable({ items, basePath = '/interviewer/interviews' }: { items: InterviewListItem[]; basePath?: string }) {
  const showInterviewer = items.some((i) => i.interviewerName !== undefined);
  return (
    <>
      <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white md:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3">Candidate</th>
              <th scope="col" className="px-4 py-3">Domains / fields</th>
              <th scope="col" className="px-4 py-3">Date &amp; time (IST)</th>
              <th scope="col" className="px-4 py-3">Mode</th>
              {showInterviewer && <th scope="col" className="px-4 py-3">Interviewer</th>}
              <th scope="col" className="px-4 py-3">Booking</th>
              <th scope="col" className="px-4 py-3">Meeting link</th>
              <th scope="col" className="px-4 py-3">Evaluation</th>
              <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((i) => (
              <tr key={i.bookingId} className="hover:bg-slate-50">
                <td className="px-4 py-3">
                  <p className="font-semibold text-slate-800">{i.candidateName}</p>
                  <p className="font-mono text-xs text-slate-500">{i.applicationId}</p>
                </td>
                <td className="max-w-56 px-4 py-3 text-slate-700">{i.selections.join(', ')}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                  {formatLongDate(i.interviewDate)}
                  <br />
                  <span className="text-slate-500">{i.timeLabel}</span>
                </td>
                <td className="px-4 py-3 capitalize text-slate-700">{i.interviewMode}</td>
                {showInterviewer && <td className="px-4 py-3 text-slate-700">{i.interviewerName}</td>}
                <td className="px-4 py-3"><Badge value={i.bookingStatus} /></td>
                <td className="px-4 py-3">
                  <Badge value={i.meetingLinkStatus} label={i.meetingLinkStatus === 'not_required' ? 'Not needed' : i.meetingLinkStatus === 'added' ? 'Added' : 'Pending'} />
                </td>
                <td className="px-4 py-3"><Badge value={i.evaluationStatus} /></td>
                <td className="px-4 py-3 text-right">
                  <Link to={`${basePath}/${i.bookingId}`} className="inline-flex items-center gap-1 font-semibold text-brand-blue hover:text-brand-navy">
                    View details <ChevronRight className="size-4" aria-hidden />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-3 md:hidden">
        {items.map((i) => (
          <li key={i.bookingId}>
            <Link to={`${basePath}/${i.bookingId}`} className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-800">{i.candidateName}</p>
                  <p className="text-sm text-slate-500">{i.selections.join(', ')}</p>
                </div>
                <Badge value={i.bookingStatus} />
              </div>
              <p className="mt-2 text-sm text-slate-700">
                {formatLongDate(i.interviewDate)} · {i.timeLabel} · <span className="capitalize">{i.interviewMode}</span>
                {i.interviewerName && <> · {i.interviewerName}</>}
              </p>
              <div className="mt-2 flex gap-2">
                <Badge value={i.evaluationStatus} label={`Evaluation: ${i.evaluationStatus}`} />
                {i.meetingLinkStatus === 'pending' && <Badge value="pending" label="Link pending" />}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
