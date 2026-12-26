import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  format,
  startOfMonth,
  endOfMonth,
  parseISO,
  isValid,
  isSameDay,
} from 'date-fns';
import axios from 'axios';
import { Button } from '../../components/ui/button';
import { Skeleton } from '../../components/ui/skeleton';
import { API_URL } from '../../config/apiConfig';
import { AttendanceMonthlyCalendar } from '../../components/AttendanceMonthlyCalendar';
import { getDateFnsLocale } from '../../utils/dateLocale';
import { cn } from '../../lib/utils';

const STATUS_COLOR = {
  present: 'hsl(var(--success))',
  late: 'hsl(var(--warning))',
  absent: 'hsl(var(--error))',
};

const getRecordDate = (record) => {
  const raw =
    record?.session?.scheduledStartAt ||
    record?.session?.date ||
    record?.date ||
    record?.markedAt;
  if (!raw) return null;
  const parsed = typeof raw === 'string' ? parseISO(raw) : new Date(raw);
  return isValid(parsed) ? parsed : null;
};

const StudentAttendanceView = () => {
  const { t } = useTranslation();
  const { user, token } = useSelector((state) => state.auth);
  const authToken = token || user?.token;
  const locale = getDateFnsLocale();

  const [initialLoading, setInitialLoading] = useState(true);
  const [monthLoading, setMonthLoading] = useState(false);
  const [attendanceData, setAttendanceData] = useState([]);
  const [selectedMonth, setSelectedMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(null);
  const [selectedClassId, setSelectedClassId] = useState(null);
  const [classes, setClasses] = useState([]);

  const fetchClasses = useCallback(async () => {
    try {
      const response = await axios.get(`${API_URL}/api/classes/my-classes`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const classData = response.data?.classes || response.data;
      setClasses(Array.isArray(classData) ? classData : []);
    } catch (error) {
      console.error('Error fetching classes:', error);
      toast.error(t('attendance.failedToLoadClasses'));
    }
  }, [authToken, t]);

  const fetchAttendanceData = useCallback(
    async (monthDate, isBackground = false) => {
      try {
        if (isBackground) setMonthLoading(true);
        const startDate = startOfMonth(monthDate);
        const endDate = endOfMonth(monthDate);
        const response = await axios.get(
          `${API_URL}/api/attendance/student/${user._id}?startDate=${startDate.toISOString()}&endDate=${endDate.toISOString()}`,
          { headers: { Authorization: `Bearer ${authToken}` } },
        );
        const rows = response.data?.attendance;
        setAttendanceData(Array.isArray(rows) ? rows : []);
      } catch (error) {
        console.error('Error fetching attendance data:', error);
        setAttendanceData([]);
        toast.error(t('attendance.failedToLoadAttendance'));
      } finally {
        if (isBackground) setMonthLoading(false);
      }
    },
    [authToken, user._id, t],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      setInitialLoading(true);
      await Promise.all([fetchClasses(), fetchAttendanceData(selectedMonth, false)]);
      if (active) setInitialLoading(false);
    })();
    return () => {
      active = false;
    };
    // Initial mount only; month changes trigger fetchAttendanceData below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!initialLoading) {
      fetchAttendanceData(selectedMonth, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMonth]);

  // The controller's $project unwinds 'class' as a scalar object, so match on record.class._id.
  const filteredAttendance = useMemo(() => {
    if (!selectedClassId) return attendanceData;
    return attendanceData.filter(
      (record) => record.class?._id && String(record.class._id) === selectedClassId,
    );
  }, [attendanceData, selectedClassId]);

  // ponytail: derived stats computed directly in render instead of useState + useEffect sync
  const stats = useMemo(() => {
    const valid = filteredAttendance.filter((r) => r && r.status);
    const total = valid.length;
    const present = valid.filter((r) => r.status === 'present' || r.status === 'late').length;
    const absent = valid.filter((r) => r.status === 'absent').length;
    const rate = total > 0 ? Math.round((present / total) * 100) : 0;
    return { total, present, absent, rate };
  }, [filteredAttendance]);

  const recordsByDay = useMemo(() => {
    const map = new Map();
    filteredAttendance.forEach((record) => {
      const d = getRecordDate(record);
      if (!d) return;
      const key = format(d, 'yyyy-MM-dd');
      const list = map.get(key) || [];
      list.push({ ...record, _parsedDate: d });
      map.set(key, list);
    });
    return map;
  }, [filteredAttendance]);

  const visibleSessions = useMemo(() => {
    const source = selectedDate
      ? recordsByDay.get(format(selectedDate, 'yyyy-MM-dd')) || []
      : filteredAttendance
          .map((r) => ({ ...r, _parsedDate: getRecordDate(r) }))
          .filter((r) => r._parsedDate);
    return [...source].sort((a, b) => b._parsedDate.getTime() - a._parsedDate.getTime());
  }, [filteredAttendance, recordsByDay, selectedDate]);

  const getDayDots = useCallback(
    (day) => {
      const records = recordsByDay.get(format(day, 'yyyy-MM-dd')) || [];
      return records.map((r) => STATUS_COLOR[r.status] || 'hsl(var(--primary))');
    },
    [recordsByDay],
  );

  const handleMonthChange = (nextMonth) => {
    setSelectedDate(null);
    setSelectedMonth(nextMonth);
  };

  const handleSelectDate = (day) => {
    setSelectedDate((prev) => (prev && isSameDay(prev, day) ? null : day));
  };

  const handleToday = () => {
    setSelectedMonth(new Date());
    setSelectedDate(null);
  };

  const legend = useMemo(
    () => [
      { label: t('attendance.present'), color: STATUS_COLOR.present },
      { label: t('attendance.absent'), color: STATUS_COLOR.absent },
      { label: t('attendance.late'), color: STATUS_COLOR.late },
    ],
    [t],
  );

  if (initialLoading) {
    return (
      <div className="container mx-auto max-w-6xl space-y-6 px-4 py-6">
        <div className="space-y-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="flex gap-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-24 rounded-md" />
          ))}
        </div>
        <div className="grid grid-cols-2 divide-y sm:grid-cols-4 sm:divide-x sm:divide-y-0 rounded-lg border border-border bg-card">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="space-y-2 p-4">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-7 w-14" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-lg border border-border bg-card p-5 space-y-4">
            <Skeleton className="h-7 w-40" />
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: 35 }, (_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          </div>
          <div className="lg:col-span-5 rounded-lg border border-border bg-card p-5 space-y-3">
            <Skeleton className="h-6 w-36" />
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-6xl space-y-6 px-4 py-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground text-balance">
          {t('attendance.myAttendance')}
        </h1>
        <p className="text-sm text-muted-foreground text-pretty">
          {t('attendance.viewAttendanceHistory')}
        </p>
      </div>

      {/* Horizontal class filter strip (replaces heavy 1/3 sidebar card) */}
      {classes.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t('navigation.classes')}
        >
          <button
            type="button"
            onClick={() => setSelectedClassId(null)}
            aria-pressed={selectedClassId === null}
            className={cn(
              'rounded-md border px-3 py-1.5 text-sm font-medium transition-colors duration-150',
              selectedClassId === null
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )}
          >
            {t('attendance.allClasses', 'All Classes')}
          </button>
          {classes.map((cls) => {
            const id = String(cls._id);
            const active = selectedClassId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedClassId(id)}
                aria-pressed={active}
                className={cn(
                  'rounded-md border px-3 py-1.5 text-sm font-medium transition-colors duration-150 truncate max-w-[220px]',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                )}
              >
                {cls.subject || cls.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Flat KPI summary strip */}
      <div className="grid grid-cols-2 divide-y divide-border rounded-lg border border-border bg-card sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            {t('attendance.attendanceRate')}
          </div>
          <div className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
            {stats.rate}%
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            {t('attendance.attendedSessions')}
          </div>
          <div className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
            {stats.present}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            {t('attendance.missedSessions')}
          </div>
          <div className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
            {stats.absent}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            {t('attendance.totalSessions')}
          </div>
          <div className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
            {stats.total}
          </div>
        </div>
      </div>

      {/* Main split: Calendar (7) + Session Ledger (5) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7">
          <AttendanceMonthlyCalendar
            currentMonth={selectedMonth}
            onMonthChange={handleMonthChange}
            selectedDate={selectedDate}
            onSelectDate={handleSelectDate}
            onToday={handleToday}
            getDayDots={getDayDots}
            legend={legend}
          />
        </div>

        <div className="lg:col-span-5 rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 sm:px-5">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-foreground truncate capitalize">
                {selectedDate
                  ? format(selectedDate, 'EEE, d MMM', { locale })
                  : t('attendance.sessionHistory', 'Session History')}
              </h2>
              <p className="text-xs text-muted-foreground tabular-nums">
                {visibleSessions.length} {t('attendance.sessions')}
              </p>
            </div>
            {selectedDate && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedDate(null)}
                className="h-8 px-2.5 text-xs shrink-0"
              >
                {t('common.all', 'All')}
              </Button>
            )}
          </div>

          {monthLoading ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-11 w-full" />
              ))}
            </div>
          ) : visibleSessions.length === 0 ? (
            <div className="px-5 py-10 text-center space-y-3">
              <p className="text-sm text-muted-foreground text-pretty">
                {t('attendance.noSessionsFound', 'No sessions found for the selected period')}
              </p>
              {selectedDate ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedDate(null)}
                >
                  {t('common.clear', 'Clear')}
                </Button>
              ) : selectedClassId ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedClassId(null)}
                >
                  {t('attendance.allClasses', 'All Classes')}
                </Button>
              ) : null}
            </div>
          ) : (
            <ul className="divide-y divide-border max-h-[460px] overflow-y-auto">
              {visibleSessions.map((session, index) => {
                const statusColor =
                  STATUS_COLOR[session.status] || 'hsl(var(--muted-foreground))';
                const timeStr = session.session?.scheduledStartAt
                  ? format(new Date(session.session.scheduledStartAt), 'HH:mm')
                  : null;

                return (
                  <li
                    key={session._id || `${session._parsedDate.toISOString()}-${index}`}
                    className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-medium text-foreground truncate">
                        {session.class?.subject || session.class?.name || '--'}
                      </div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {format(session._parsedDate, 'EEE, d MMM', { locale })}
                        {timeStr ? ` · ${timeStr}` : ''}
                      </div>
                      {session.note && (
                        <p className="text-xs text-muted-foreground text-pretty pt-0.5">
                          {session.note}
                        </p>
                      )}
                    </div>

                    <span className="inline-flex shrink-0 items-center gap-1.5 pt-0.5 text-xs font-medium text-foreground">
                      <span
                        className="size-2 rounded-full"
                        style={{ backgroundColor: statusColor }}
                      />
                      {t(`attendance.${session.status}`)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default StudentAttendanceView;
