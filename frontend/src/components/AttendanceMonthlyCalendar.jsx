import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  eachDayOfInterval,
  endOfMonth,
  format,
  isSameDay,
  startOfMonth,
} from 'date-fns';
import { useTranslation } from 'react-i18next';
import { Button } from './ui/button';
import { cn } from '../lib/utils';
import { getDateFnsLocale } from '../utils/dateLocale';

/**
 * Shared flat monthly calendar for student, teacher, and admin attendance views.
 * Dots are passed as CSS background color values (e.g. 'hsl(var(--success))') so all
 * app themes (including high-contrast and dark mode) stay legible.
 */
export function AttendanceMonthlyCalendar({
  currentMonth,
  onMonthChange,
  selectedDate = null,
  onSelectDate,
  onToday,
  getDayDots,
  legend = [],
}) {
  const { t } = useTranslation();
  const locale = getDateFnsLocale();
  const today = new Date();

  const firstDay = startOfMonth(currentMonth);
  const days = eachDayOfInterval({
    start: firstDay,
    end: endOfMonth(currentMonth),
  });
  // Monday = 0 ... Sunday = 6
  const leadingEmptyDays = (firstDay.getDay() + 6) % 7;

  const weekdays = [
    t('calendar.days.mon', 'Mo'),
    t('calendar.days.tue', 'Tu'),
    t('calendar.days.wed', 'We'),
    t('calendar.days.thu', 'Th'),
    t('calendar.days.fri', 'Fr'),
    t('calendar.days.sat', 'Sa'),
    t('calendar.days.sun', 'Su'),
  ];

  // ponytail: date-fns standalone month format ('LLLL yyyy') replaces a 12-entry i18n lookup array
  const monthLabel = format(currentMonth, 'LLLL yyyy', { locale });

  const goPrev = () =>
    onMonthChange(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1));
  const goNext = () =>
    onMonthChange(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1));
  const handleToday = () => {
    if (onToday) {
      onToday();
    } else {
      onMonthChange(new Date());
    }
  };

  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
        <h2 className="text-base font-semibold capitalize text-foreground tabular-nums">
          {monthLabel}
        </h2>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleToday}
            className="h-8 px-2.5 text-xs"
          >
            {t('attendance.today', 'Today')}
          </Button>
          <div className="flex items-center rounded-md border border-border">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={goPrev}
              aria-label={t('common.previous', 'Previous')}
              className="size-8 rounded-r-none"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={goNext}
              aria-label={t('common.next', 'Next')}
              className="size-8 rounded-l-none border-l border-border"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      <div className="p-3 sm:p-5">
        <div className="mb-2 grid grid-cols-7 gap-1 sm:gap-1.5">
          {weekdays.map((day, idx) => (
            <div
              key={`${day}-${idx}`}
              className="flex h-7 items-center justify-center text-xs font-medium text-muted-foreground"
            >
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {Array.from({ length: leadingEmptyDays }).map((_, i) => (
            <div key={`empty-${i}`} className="h-11 sm:h-14" aria-hidden="true" />
          ))}

          {days.map((day) => {
            const isToday = isSameDay(day, today);
            const isSelected = Boolean(selectedDate && isSameDay(day, selectedDate));
            const dots = getDayDots ? getDayDots(day) : [];
            const hasActivity = dots.length > 0;

            return (
              <button
                key={format(day, 'yyyy-MM-dd')}
                type="button"
                onClick={() => onSelectDate?.(day)}
                aria-pressed={isSelected}
                aria-label={format(day, 'PPPP', { locale })}
                className={cn(
                  'flex h-11 sm:h-14 flex-col items-center justify-center gap-1 rounded-md border text-sm tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isSelected
                    ? 'border-primary bg-primary text-primary-foreground font-semibold'
                    : isToday
                      ? 'border-primary/50 bg-muted/60 text-foreground font-semibold hover:bg-muted'
                      : hasActivity
                        ? 'border-border/70 bg-background text-foreground hover:bg-muted/50'
                        : 'border-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground',
                )}
              >
                <span className="leading-none">{format(day, 'd')}</span>
                <span className="flex h-1.5 items-center justify-center gap-1">
                  {dots.slice(0, 3).map((color, idx) => (
                    <span
                      key={idx}
                      className={cn(
                        'size-1.5 rounded-full',
                        isSelected && 'ring-1 ring-primary-foreground/60',
                      )}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>

        {legend.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
            {legend.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5">
                <span
                  className="size-2 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                {item.label}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
