import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  buildCalendarMonthGrid,
  localIsoDate,
  normalizeDueDateInput,
  resolveInitialCalendarMonth,
  shiftCalendarMonth
} from './dueAndAssignee';

interface TodoDueDatePopoverProps {
  value: string;
  onChange: (nextIsoDate: string) => void;
  minDate?: string;
  maxDate?: string;
  rangeStart?: string;
  rangeEnd?: string;
  placeholder?: string;
  testId?: string;
}

const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

/**
 * Custom Popover date picker with a light dimmed backdrop, crisp high-contrast shadow contour,
 * optional min/max schedule bounds, range highlighting, and Today / Tomorrow / Clear shortcuts.
 */
export const TodoDueDatePopover: React.FC<TodoDueDatePopoverProps> = ({
  value,
  onChange,
  minDate,
  maxDate,
  rangeStart,
  rangeEnd,
  placeholder = '选择日期',
  testId = 'due-date-trigger'
}) => {
  const normalizedValue = normalizeDueDateInput(value) ?? '';
  const cleanMinDate = normalizeDueDateInput(minDate);
  const cleanMaxDate = normalizeDueDateInput(maxDate);
  const cleanRangeStart = normalizeDueDateInput(rangeStart);
  const cleanRangeEnd = normalizeDueDateInput(rangeEnd);

  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(() => resolveInitialCalendarMonth(normalizedValue));

  const todayIso = localIsoDate(0);
  const tomorrowIso = localIsoDate(1);
  const todayDisabled = Boolean(
    (cleanMinDate && todayIso < cleanMinDate) || (cleanMaxDate && todayIso > cleanMaxDate)
  );
  const tomorrowDisabled = Boolean(
    (cleanMinDate && tomorrowIso < cleanMinDate) || (cleanMaxDate && tomorrowIso > cleanMaxDate)
  );
  const cells = useMemo(
    () => buildCalendarMonthGrid(viewMonth.year, viewMonth.monthIndex, todayIso),
    [todayIso, viewMonth.monthIndex, viewMonth.year]
  );

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open]);

  const toggleOpen = () => {
    setOpen(prev => {
      const next = !prev;
      if (next) {
        setViewMonth(resolveInitialCalendarMonth(normalizedValue || cleanMinDate || cleanMaxDate));
      }
      return next;
    });
  };

  const handleSelectDate = (isoDate: string) => {
    onChange(isoDate);
    setOpen(false);
  };

  return (
    <div className="relative">
      {open && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-slate-950/15 backdrop-blur-[1px]"
          onClick={() => setOpen(false)}
        />
      )}

      <button
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid={testId}
        className={`relative inline-flex h-6 items-center gap-1.5 rounded-full border px-2.5 text-[10px] font-medium transition-all outline-none ${
          open
            ? 'z-50 border-sky-500 bg-white text-sky-700 shadow-sm ring-2 ring-sky-200/80'
            : normalizedValue
              ? 'border-slate-300/90 bg-slate-50 text-slate-800 hover:border-sky-300 hover:bg-white'
              : 'border-slate-300/80 bg-slate-50 text-slate-500 hover:border-sky-300 hover:bg-white hover:text-slate-700'
        }`}
        title={placeholder}
      >
        <Calendar size={11} className={open || normalizedValue ? 'text-sky-600' : 'text-slate-400'} />
        <span className="font-mono">{normalizedValue || placeholder}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={placeholder}
          data-testid="due-date-popover"
          className="absolute left-0 top-full z-50 mt-2 w-[296px] max-w-[calc(100vw-2.5rem)] overflow-hidden rounded-2xl border border-slate-300/90 bg-white text-slate-800 shadow-[0_24px_48px_-12px_rgba(15,23,42,0.28),0_0_0_1px_rgba(15,23,42,0.08)]"
          onClick={event => event.stopPropagation()}
        >
          {/* Header: Month navigation separated by dashed border */}
          <div className="flex items-center justify-between border-b border-dashed border-slate-200 bg-slate-50/95 px-3.5 py-2.5">
            <button
              type="button"
              onClick={() =>
                setViewMonth(prev => shiftCalendarMonth(prev.year, prev.monthIndex, -1))
              }
              className="rounded-lg p-1 text-slate-500 transition-colors hover:bg-white hover:text-slate-900 hover:shadow-xs"
              title="上个月"
              aria-label="上个月"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              onClick={() => setViewMonth(resolveInitialCalendarMonth(null))}
              className="rounded-md px-2 py-0.5 text-[12px] font-black tracking-tight text-slate-900 transition-colors hover:bg-white"
              title="回到本月"
            >
              {viewMonth.year} 年 {viewMonth.monthIndex + 1} 月
            </button>
            <button
              type="button"
              onClick={() =>
                setViewMonth(prev => shiftCalendarMonth(prev.year, prev.monthIndex, 1))
              }
              className="rounded-lg p-1 text-slate-500 transition-colors hover:bg-white hover:text-slate-900 hover:shadow-xs"
              title="下个月"
              aria-label="下个月"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          {/* Calendar Grid */}
          <div className="p-3">
            <div className="mb-1.5 grid grid-cols-7 text-center text-[10px] font-bold text-slate-400">
              {WEEKDAY_LABELS.map(label => (
                <div key={label} className="py-0.5">
                  {label}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-y-1 text-center">
              {cells.map(cell => {
                const isSelected = normalizedValue === cell.isoDate;
                const isDisabled = Boolean(
                  (cleanMinDate && cell.isoDate < cleanMinDate) ||
                    (cleanMaxDate && cell.isoDate > cleanMaxDate)
                );
                const isRangeEndpoint =
                  Boolean(cleanRangeStart && cleanRangeEnd) &&
                  (cell.isoDate === cleanRangeStart || cell.isoDate === cleanRangeEnd);
                const inRange =
                  Boolean(cleanRangeStart && cleanRangeEnd) &&
                  cell.isoDate > (cleanRangeStart as string) &&
                  cell.isoDate < (cleanRangeEnd as string);

                return (
                  <button
                    key={cell.isoDate}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleSelectDate(cell.isoDate)}
                    aria-label={cell.isoDate}
                    aria-pressed={isSelected}
                    className={`mx-auto grid h-8 w-8 place-items-center rounded-lg text-[11px] transition-all ${
                      isDisabled
                        ? 'cursor-not-allowed text-slate-300/60 line-through'
                        : isSelected
                          ? 'bg-sky-600 font-bold text-white shadow-sm ring-2 ring-sky-200'
                          : isRangeEndpoint
                            ? 'border border-sky-300 bg-sky-100/80 font-bold text-sky-800'
                            : inRange
                              ? 'bg-sky-50/90 font-semibold text-sky-700 hover:bg-sky-100'
                              : cell.isToday
                                ? 'bg-sky-50/80 font-bold text-sky-700 ring-2 ring-sky-400/75 hover:bg-sky-100'
                                : cell.inCurrentMonth
                                  ? 'font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                                  : 'text-slate-300 hover:bg-slate-50 hover:text-slate-500'
                    }`}
                  >
                    {cell.dayNumber}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Footer Shortcuts */}
          <div className="flex items-center justify-between border-t border-slate-200/80 bg-slate-50/80 px-3.5 py-2 text-[11px]">
            {normalizedValue ? (
              <button
                type="button"
                onClick={() => handleSelectDate('')}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600"
              >
                <X size={11} />
                清除
              </button>
            ) : (
              <span className="text-[10px] text-slate-400">点击日期设定</span>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={todayDisabled}
                onClick={() => handleSelectDate(todayIso)}
                className={`rounded-full border px-2.5 py-0.5 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  normalizedValue === todayIso
                    ? 'border-sky-500 bg-sky-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700'
                }`}
              >
                今天
              </button>
              <button
                type="button"
                disabled={tomorrowDisabled}
                onClick={() => handleSelectDate(tomorrowIso)}
                className={`rounded-full border px-2.5 py-0.5 font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  normalizedValue === tomorrowIso
                    ? 'border-sky-500 bg-sky-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700'
                }`}
              >
                明天
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
