import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import {
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import axios from 'axios';
import { Search } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Checkbox } from './ui/checkbox';
import { Skeleton } from './ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';
import { AttendanceMonthlyCalendar } from './AttendanceMonthlyCalendar';
import { API_URL } from '../config/apiConfig';
import { getDateFnsLocale } from '../utils/dateLocale';
import { convertToCSV, downloadCSV } from '../utils/exportUtils';
import { cn } from '../lib/utils';

const SAVED_COLOR = 'hsl(var(--success))';
const PENDING_COLOR = 'hsl(var(--warning))';

const StudentRow = React.memo(({ student, t, onToggle, onNoteChange }) => (
  <div
    className={cn(
      'flex flex-col gap-2.5 px-3 py-2.5 transition-colors duration-150 sm:flex-row sm:items-center sm:justify-between',
      !student.present ? 'bg-destructive/5' : 'bg-background',
    )}
  >
    <span
      className={cn(
        'text-sm font-medium truncate',
        !student.present ? 'text-destructive' : 'text-foreground',
      )}
    >
      {student.name}
    </span>

    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:justify-end">
      <div
        className="inline-flex rounded-md border border-border bg-muted/50 p-0.5 shrink-0"
        role="group"
        aria-label={student.name}
      >
        <button
          type="button"
          aria-pressed={student.present}
          onClick={() => onToggle(student.studentId, true)}
          className={cn(
            'rounded-sm px-2.5 py-1 text-xs font-medium transition-colors duration-150',
            student.present
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t('attendance.present')}
        </button>
        <button
          type="button"
          aria-pressed={!student.present}
          onClick={() => onToggle(student.studentId, false)}
          className={cn(
            'rounded-sm px-2.5 py-1 text-xs font-medium transition-colors duration-150',
            !student.present
              ? 'bg-destructive text-destructive-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t('attendance.absent')}
        </button>
      </div>

      <Input
        placeholder={t('attendance.addNote')}
        aria-label={`${student.name} ${t('attendance.note')}`}
        value={student.note || ''}
        onChange={(e) => onNoteChange(student.studentId, e.target.value)}
        className="h-8 flex-1 text-xs sm:w-44 sm:flex-none"
      />
    </div>
  </div>
));

const buildSessionTimestamp = (date, timeStr) => {
  if (!timeStr || !/^\d{2}:\d{2}$/.test(timeStr)) return timeStr || '';
  const dt = new Date(`${format(date, 'yyyy-MM-dd')}T${timeStr}:00`);
  return Number.isNaN(dt.getTime()) ? timeStr : dt.toISOString();
};

/**
 * Shared attendance workspace for teachers (mode="teacher") and admins (mode="admin").
 * ponytail: collapses ~2,750 lines of duplicated teacher/admin pages into one component.
 */
export default function AttendanceWorkspace({ mode = 'teacher' }) {
  const isAdmin = mode === 'admin';
  const { t } = useTranslation();
  const { user } = useSelector((state) => state.auth);
  const token = user?.token;
  const locale = getDateFnsLocale();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [classes, setClasses] = useState([]);
  const [schoolBranches, setSchoolBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState('all');
  const [processedClasses, setProcessedClasses] = useState(() => new Set());

  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [currentMonthDate, setCurrentMonthDate] = useState(() => new Date());
  const [panelTab, setPanelTab] = useState('day');
  const [monthFilter, setMonthFilter] = useState('all');

  // Roll-call dialog state
  const [classPopupOpen, setClassPopupOpen] = useState(false);
  const [selectedClass, setSelectedClass] = useState(null);
  const [classDate, setClassDate] = useState(null);
  const [popupLoading, setPopupLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [popupStudentFilter, setPopupStudentFilter] = useState('');
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [classAttendance, setClassAttendance] = useState({
    wasHeld: true,
    startTime: '',
    endTime: '',
    students: [],
    notes: '',
  });

  // Admin export dialog state
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const [exportStudents, setExportStudents] = useState([]);
  const [exportStudentSearch, setExportStudentSearch] = useState('');
  const [isSearchingExportStudents, setIsSearchingExportStudents] = useState(false);
  const [exportConfig, setExportConfig] = useState({
    type: 'all',
    filterId: '',
    dateRange: 'month',
    customStartDate: '',
    customEndDate: '',
  });

  const fetchClasses = useCallback(async () => {
    const endpoint = isAdmin
      ? `${API_URL}/api/classes`
      : `${API_URL}/api/classes/my-teaching-classes`;
    const response = await axios.get(endpoint, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const classData = response.data?.classes || response.data;
    setClasses(Array.isArray(classData) ? classData : []);
  }, [isAdmin, token]);

  const loadProcessedClasses = useCallback(
    async (monthDate) => {
      try {
        const response = await axios.get(
          `${API_URL}/api/attendance/processed-classes`,
          {
            headers: { Authorization: `Bearer ${token}` },
            params: {
              startDate: format(startOfMonth(monthDate), 'yyyy-MM-dd'),
              endDate: format(endOfMonth(monthDate), 'yyyy-MM-dd'),
            },
          },
        );
        if (response.data?.success && Array.isArray(response.data.data)) {
          setProcessedClasses(
            new Set(response.data.data.map((item) => `${item.classId}-${item.date}`)),
          );
        }
      } catch (err) {
        console.error('Error loading processed classes:', err);
      }
    },
    [token],
  );

  const loadInitial = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      await fetchClasses();
    } catch (err) {
      console.error('Error loading attendance data:', err);
      setError(t('attendance.failedToLoadClasses'));
      toast.error(t('attendance.failedToLoadClasses'));
    } finally {
      setLoading(false);
    }
  }, [fetchClasses, t]);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (!isAdmin || classes.length === 0) return;
    const branchIds = [...new Set(classes.map((cls) => cls.schoolBranch))].filter(Boolean);
    if (branchIds.length === 0) return;

    let active = true;
    axios
      .get(`${API_URL}/api/schools`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      .then((res) => {
        if (!active) return;
        const map = {};
        (res.data || []).forEach((s) => {
          map[s._id] = s.name;
        });
        setSchoolBranches(branchIds.map((id) => ({ id, name: map[id] || id })));
      })
      .catch(() => {
        if (!active) return;
        setSchoolBranches(branchIds.map((id) => ({ id, name: id })));
      });

    return () => {
      active = false;
    };
  }, [isAdmin, classes, token]);

  useEffect(() => {
    if (classes.length > 0) {
      loadProcessedClasses(currentMonthDate);
    }
  }, [classes.length, currentMonthDate, loadProcessedClasses]);

  const getClassesForDay = useCallback(
    (date) => {
      const dayName = format(date, 'EEEE');
      return classes.filter((cls) => {
        const scheduled = cls.schedule?.some((sch) => sch.day === dayName);
        const matchesBranch =
          !isAdmin || selectedBranch === 'all' || cls.schoolBranch === selectedBranch;
        return scheduled && matchesBranch && cls.active;
      });
    },
    [classes, isAdmin, selectedBranch],
  );

  // ponytail: plain derived lists replace DOM scroll + IntersectionObserver hacks
  const monthlyInstances = useMemo(() => {
    const days = eachDayOfInterval({
      start: startOfMonth(currentMonthDate),
      end: endOfMonth(currentMonthDate),
    });
    const list = [];
    days.forEach((day) => {
      const dateStr = format(day, 'yyyy-MM-dd');
      const dayName = format(day, 'EEEE');
      getClassesForDay(day).forEach((cls) => {
        const isProcessed = processedClasses.has(`${cls._id}-${dateStr}`);
        const startTime =
          cls.schedule?.find((sch) => sch.day === dayName)?.startTime || '--:--';
        list.push({ ...cls, date: day, dateStr, isProcessed, startTime });
      });
    });
    return list;
  }, [currentMonthDate, getClassesForDay, processedClasses]);

  const monthStats = useMemo(() => {
    const total = monthlyInstances.length;
    const saved = monthlyInstances.filter((i) => i.isProcessed).length;
    return { total, saved, pending: total - saved };
  }, [monthlyInstances]);

  const visibleMonthInstances = useMemo(() => {
    if (monthFilter === 'pending') {
      return monthlyInstances.filter((i) => !i.isProcessed);
    }
    return monthlyInstances;
  }, [monthlyInstances, monthFilter]);

  const selectedDateClasses = useMemo(() => {
    const dateStr = format(selectedDate, 'yyyy-MM-dd');
    const dayName = format(selectedDate, 'EEEE');
    return getClassesForDay(selectedDate).map((cls) => ({
      ...cls,
      date: selectedDate,
      dateStr,
      isProcessed: processedClasses.has(`${cls._id}-${dateStr}`),
      startTime: cls.schedule?.find((sch) => sch.day === dayName)?.startTime || '--:--',
    }));
  }, [selectedDate, getClassesForDay, processedClasses]);

  const getDayDots = useCallback(
    (day) => {
      const dateStr = format(day, 'yyyy-MM-dd');
      return getClassesForDay(day).map((cls) =>
        processedClasses.has(`${cls._id}-${dateStr}`) ? SAVED_COLOR : PENDING_COLOR,
      );
    },
    [getClassesForDay, processedClasses],
  );

  const legend = useMemo(
    () => [
      { label: t('attendance.saved'), color: SAVED_COLOR },
      { label: t('attendance.pending'), color: PENDING_COLOR },
    ],
    [t],
  );

  const handleSelectDate = (day) => {
    setSelectedDate(day);
    setPanelTab('day');
  };

  const handleToday = () => {
    const today = new Date();
    setCurrentMonthDate(today);
    setSelectedDate(today);
    setPanelTab('day');
  };

  const openClassPopup = async (classData, date) => {
    const dayName = format(date, 'EEEE');
    const scheduleForDay = classData.schedule?.find((sch) => sch.day === dayName);
    const dateStr = format(date, 'yyyy-MM-dd');

    setSelectedDate(date);
    setSelectedClass(classData);
    setClassDate(date);
    setPopupStudentFilter('');
    setClassPopupOpen(true);
    setPopupLoading(true);
    setClassAttendance({
      wasHeld: true,
      startTime: scheduleForDay?.startTime || '',
      endTime: scheduleForDay?.endTime || '',
      students: [],
      notes: '',
    });

    try {
      const [studentsRes, attendanceRes] = await Promise.all([
        axios
          .get(`${API_URL}/api/classes/${classData._id}/students`, {
            headers: { Authorization: `Bearer ${token}` },
          })
          .catch(() => ({ data: [] })),
        axios
          .get(`${API_URL}/api/attendance/class-attendance`, {
            headers: { Authorization: `Bearer ${token}` },
            params: { classId: classData._id, date: dateStr },
          })
          .catch(() => ({ data: { success: false } })),
      ]);

      const classStudents = Array.isArray(studentsRes.data) ? studentsRes.data : [];
      const existing = attendanceRes.data?.success ? attendanceRes.data.data : null;

      if (existing) {
        setProcessedClasses((prev) => new Set([...prev, `${classData._id}-${dateStr}`]));
        setClassAttendance({
          wasHeld: existing.wasHeld || false,
          startTime: existing.startTime || scheduleForDay?.startTime || '',
          endTime: existing.endTime || scheduleForDay?.endTime || '',
          students: classStudents.map((s) => {
            const match = existing.students?.find(
              (es) => es.studentId === s._id || es.studentId?._id === s._id,
            );
            return {
              studentId: s._id,
              name: s.name,
              present: match ? match.present : true,
              note: match ? match.note : '',
            };
          }),
          notes: existing.notes || '',
        });
      } else {
        setClassAttendance((prev) => ({
          ...prev,
          students: classStudents.map((s) => ({
            studentId: s._id,
            name: s.name,
            present: true,
            note: '',
          })),
        }));
      }
    } catch (err) {
      console.error('Error opening attendance dialog:', err);
      toast.error(t('attendance.failedToLoadAttendance'));
    } finally {
      setPopupLoading(false);
    }
  };

  const updateStudentField = useCallback((studentId, field, value) => {
    setClassAttendance((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.studentId === studentId ? { ...s, [field]: value } : s,
      ),
    }));
  }, []);

  const handleToggleAttendance = useCallback(
    (studentId, present) => updateStudentField(studentId, 'present', present),
    [updateStudentField],
  );

  const handleNoteChange = useCallback(
    (studentId, note) => updateStudentField(studentId, 'note', note),
    [updateStudentField],
  );

  const filteredPopupStudents = useMemo(() => {
    const q = popupStudentFilter.trim().toLowerCase();
    if (!q) return classAttendance.students;
    return classAttendance.students.filter((s) => s.name?.toLowerCase().includes(q));
  }, [classAttendance.students, popupStudentFilter]);

  const absentCount = useMemo(
    () => classAttendance.students.filter((s) => !s.present).length,
    [classAttendance.students],
  );

  const isSelectedClassProcessed = Boolean(
    selectedClass &&
      classDate &&
      processedClasses.has(`${selectedClass._id}-${format(classDate, 'yyyy-MM-dd')}`),
  );

  const saveClassAttendance = async () => {
    if (!selectedClass || !classDate) return;
    try {
      setSaving(true);
      const dateStr = format(classDate, 'yyyy-MM-dd');
      const payload = {
        classId: selectedClass._id,
        date: dateStr,
        wasHeld: classAttendance.wasHeld,
        startTime: buildSessionTimestamp(classDate, classAttendance.startTime),
        endTime: buildSessionTimestamp(classDate, classAttendance.endTime),
        students: classAttendance.students,
        notes: classAttendance.notes,
      };

      const response = await axios.post(
        `${API_URL}/api/attendance/class-session`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        },
      );

      if (response.data?.success) {
        toast.success(t('attendance.attendanceSaved'));
        setProcessedClasses((prev) => new Set([...prev, `${selectedClass._id}-${dateStr}`]));
        setClassPopupOpen(false);
        setPopupStudentFilter('');
      } else {
        throw new Error('Attendance save did not return success');
      }
    } catch (err) {
      console.error('Error saving attendance:', err);
      toast.error(t('attendance.failedToSaveAttendance'));
    } finally {
      setSaving(false);
    }
  };

  const handleResetAttendance = async () => {
    if (!isAdmin || !selectedClass || !classDate) return;
    try {
      const dateStr = format(classDate, 'yyyy-MM-dd');
      const response = await axios.delete(
        `${API_URL}/api/attendance/class-session/${selectedClass._id}/${dateStr}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );

      if (response.data?.success) {
        toast.success(
          t('attendance.attendanceResetSuccess', 'Attendance reset successfully'),
        );
        setProcessedClasses((prev) => {
          const next = new Set(prev);
          next.delete(`${selectedClass._id}-${dateStr}`);
          return next;
        });
        setResetConfirmOpen(false);
        setClassPopupOpen(false);
      }
    } catch (err) {
      console.error('Error resetting attendance:', err);
      toast.error(t('attendance.failedToResetAttendance', 'Failed to reset attendance'));
    }
  };

  // Admin student search for export
  useEffect(() => {
    if (!isAdmin || !exportStudentSearch || exportStudentSearch.length < 2) return;
    const timer = setTimeout(async () => {
      try {
        setIsSearchingExportStudents(true);
        const response = await axios.get(`${API_URL}/api/attendance/students/search`, {
          headers: { Authorization: `Bearer ${token}` },
          params: { query: exportStudentSearch },
        });
        if (response.data?.success) {
          setExportStudents(response.data.students || []);
        }
      } catch (err) {
        console.error('Error searching students for export:', err);
      } finally {
        setIsSearchingExportStudents(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [isAdmin, exportStudentSearch, token]);

  const handleExport = async () => {
    try {
      setExportLoading(true);
      const today = new Date();
      let start;
      let end;

      if (exportConfig.dateRange === 'week') {
        start = format(startOfWeek(today, { weekStartsOn: 1 }), 'yyyy-MM-dd');
        end = format(endOfWeek(today, { weekStartsOn: 1 }), 'yyyy-MM-dd');
      } else if (exportConfig.dateRange === 'custom') {
        if (!exportConfig.customStartDate || !exportConfig.customEndDate) {
          toast.error(t('attendance.selectDates', 'Please select start and end dates'));
          return;
        }
        start = exportConfig.customStartDate;
        end = exportConfig.customEndDate;
      } else {
        start = format(startOfMonth(today), 'yyyy-MM-dd');
        end = format(endOfMonth(today), 'yyyy-MM-dd');
      }

      const params = { type: exportConfig.type, startDate: start, endDate: end };
      if (exportConfig.type !== 'all') {
        if (!exportConfig.filterId) {
          toast.error(t('attendance.selectTarget', 'Please select a target for export'));
          return;
        }
        params.filterId = exportConfig.filterId;
      }

      const response = await axios.get(`${API_URL}/api/attendance/export`, {
        headers: { Authorization: `Bearer ${token}` },
        params,
      });

      const data = response.data?.data;
      if (!response.data?.success || !Array.isArray(data)) return;
      if (data.length === 0) {
        toast.info(
          t('attendance.noDataForExport', 'No records found for the selected criteria'),
        );
        return;
      }

      const total = data.length;
      const present = data.filter((r) => r.status === 'present').length;
      const absent = data.filter((r) => r.status === 'absent').length;
      const uniqueSessions = new Set(
        data.map((r) => `${format(new Date(r.date), 'yyyy-MM-dd')}|${r.className}`),
      ).size;
      const percentage = total > 0 ? ((present / total) * 100).toFixed(2) : 0;

      const formattedData = data
        .filter((r) => r.status === 'absent')
        .map((r) => ({
          ...r,
          date: r.date ? format(new Date(r.date), 'yyyy-MM-dd') : '',
          status: t(`attendance.${r.status}`),
        }));

      const columns = [
        { key: 'date', label: t('common.date') },
        { key: 'className', label: t('classes.className') },
        { key: 'studentName', label: t('students.studentName') },
        { key: 'status', label: t('common.status') },
        { key: 'note', label: t('attendance.note') },
      ];

      let csv = convertToCSV(formattedData, columns);
      csv += `\n\n`;
      csv += `${t('attendance.totalPresent', 'Total Present')},${present}\n`;
      csv += `${t('attendance.totalAbsent', 'Total Absent')},${absent}\n`;
      csv += `${t('attendance.totalSessions')},${uniqueSessions}\n`;
      csv += `${t('attendance.attendancePercentage', 'Attendance Rate')},${percentage}%\n`;

      downloadCSV(csv, `Attendance_${exportConfig.type}_${start}_${end}.csv`);
      toast.success(t('attendance.exportCompleted'));
      setExportDialogOpen(false);
    } catch (err) {
      console.error('Export error:', err);
      toast.error(t('attendance.exportFailed'));
    } finally {
      setExportLoading(false);
    }
  };

  if (loading && classes.length === 0) {
    return (
      <div className="container mx-auto max-w-6xl space-y-6 px-4 py-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-2">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-4 w-72" />
          </div>
          {isAdmin && <Skeleton className="h-9 w-40" />}
        </div>
        <div className="grid grid-cols-3 divide-x rounded-lg border border-border bg-card">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="space-y-2 p-4">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-7 w-12" />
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
            <Skeleton className="h-9 w-full" />
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error && classes.length === 0) {
    return (
      <div className="container mx-auto max-w-6xl px-4 py-6">
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-center space-y-3">
          <p className="text-sm text-destructive text-pretty">{error}</p>
          <Button type="button" onClick={loadInitial} variant="outline" size="sm">
            {t('common.refresh', 'Retry')}
          </Button>
        </div>
      </div>
    );
  }

  const isViewingToday = isSameDay(selectedDate, new Date());

  return (
    <div className="container mx-auto max-w-6xl space-y-6 px-4 py-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-foreground text-balance">
            {isAdmin ? t('attendance.weeklyManagement') : t('attendance.managementTitle')}
          </h1>
          <p className="text-sm text-muted-foreground text-pretty">
            {isAdmin
              ? t('attendance.manageWeeklyAttendance')
              : t('attendance.managementDescription')}
          </p>
        </div>

        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            {schoolBranches.length > 0 && (
              <Select value={selectedBranch} onValueChange={setSelectedBranch}>
                <SelectTrigger className="h-9 w-[180px] bg-card text-sm">
                  <SelectValue placeholder={t('attendance.selectBranch', 'Select Branch')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {t('attendance.allBranches', 'All Branches')}
                  </SelectItem>
                  {schoolBranches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Dialog open={exportDialogOpen} onOpenChange={setExportDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm" className="h-9">
                  {t('attendance.exportReports', 'Export Reports')}
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[95vw] sm:max-w-md max-h-[90dvh] p-0 gap-0 overflow-hidden flex flex-col">
                <DialogHeader className="border-b border-border px-5 py-4 pr-12 text-left">
                  <DialogTitle className="text-lg font-semibold">
                    {t('attendance.exportReports', 'Export Reports')}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground text-pretty">
                    {t(
                      'attendance.exportDescription',
                      'Generate and download attendance reports in CSV format',
                    )}
                  </DialogDescription>
                </DialogHeader>

                <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
                  <div className="space-y-2">
                    <Label className="text-xs font-medium text-muted-foreground">
                      {t('attendance.exportScope', 'Export Scope')}
                    </Label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {['all', 'class', 'student'].map((type) => (
                        <Button
                          key={type}
                          type="button"
                          size="sm"
                          variant={exportConfig.type === type ? 'default' : 'outline'}
                          onClick={() =>
                            setExportConfig({ ...exportConfig, type, filterId: '' })
                          }
                        >
                          {t(
                            `attendance.${type}`,
                            type.charAt(0).toUpperCase() + type.slice(1),
                          )}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {exportConfig.type === 'class' && (
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">
                        {t('attendance.selectClass')}
                      </Label>
                      <Select
                        value={exportConfig.filterId}
                        onValueChange={(val) =>
                          setExportConfig({ ...exportConfig, filterId: val })
                        }
                      >
                        <SelectTrigger className="h-9">
                          <SelectValue
                            placeholder={t('attendance.chooseClass', 'Select a class...')}
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {classes.map((cls) => (
                            <SelectItem key={cls._id} value={cls._id}>
                              {cls.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {exportConfig.type === 'student' && (
                    <div className="space-y-2">
                      <Label className="text-xs font-medium text-muted-foreground">
                        {t('attendance.selectStudent')}
                      </Label>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          placeholder={t('attendance.searchStudents')}
                          value={exportStudentSearch}
                          onChange={(e) => {
                            setExportStudentSearch(e.target.value);
                            setExportConfig((prev) =>
                              prev.filterId ? { ...prev, filterId: '' } : prev,
                            );
                          }}
                          className="h-9 pl-9"
                        />
                      </div>
                      {isSearchingExportStudents && (
                        <p className="text-xs text-muted-foreground">
                          {t('common.loading')}
                        </p>
                      )}
                      {exportStudents.length > 0 && (
                        <div className="max-h-36 divide-y divide-border overflow-y-auto rounded-md border border-border">
                          {exportStudents.map((student) => (
                            <button
                              key={student._id}
                              type="button"
                              onClick={() => {
                                setExportConfig({
                                  ...exportConfig,
                                  filterId: student._id,
                                });
                                setExportStudentSearch(student.name);
                                setExportStudents([]);
                              }}
                              className={cn(
                                'flex w-full flex-col px-3 py-2 text-left text-sm transition-colors hover:bg-muted/60',
                                exportConfig.filterId === student._id && 'bg-muted',
                              )}
                            >
                              <span className="font-medium text-foreground">
                                {student.name}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {student.email}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label className="text-xs font-medium text-muted-foreground">
                      {t('attendance.dateRange', 'Date Range')}
                    </Label>
                    <Select
                      value={exportConfig.dateRange}
                      onValueChange={(val) =>
                        setExportConfig({ ...exportConfig, dateRange: val })
                      }
                    >
                      <SelectTrigger className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="week">{t('attendance.currentWeek')}</SelectItem>
                        <SelectItem value="month">
                          {t('attendance.currentMonth', 'Current Month')}
                        </SelectItem>
                        <SelectItem value="custom">
                          {t('attendance.customRange', 'Custom Range')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {exportConfig.dateRange === 'custom' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-medium text-muted-foreground">
                          {t('attendance.startDate', 'Start Date')}
                        </Label>
                        <Input
                          type="date"
                          value={exportConfig.customStartDate}
                          onChange={(e) =>
                            setExportConfig({
                              ...exportConfig,
                              customStartDate: e.target.value,
                            })
                          }
                          className="h-9 tabular-nums"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs font-medium text-muted-foreground">
                          {t('attendance.endDate', 'End Date')}
                        </Label>
                        <Input
                          type="date"
                          value={exportConfig.customEndDate}
                          onChange={(e) =>
                            setExportConfig({
                              ...exportConfig,
                              customEndDate: e.target.value,
                            })
                          }
                          className="h-9 tabular-nums"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <DialogFooter className="border-t border-border bg-muted/30 px-5 py-3 flex-row justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setExportDialogOpen(false)}
                  >
                    {t('common.cancel')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleExport}
                    disabled={exportLoading}
                  >
                    {exportLoading
                      ? t('common.loading')
                      : t('attendance.downloadCSV', 'Download CSV')}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        )}
      </div>

      {/* Flat monthly summary strip */}
      <div className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-card">
        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            {t('attendance.totalSessions')}
          </div>
          <div className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
            {monthStats.total}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            {t('attendance.saved')}
          </div>
          <div className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
            {monthStats.saved}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs font-medium text-muted-foreground">
            {t('attendance.pending')}
          </div>
          <div className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
            {monthStats.pending}
          </div>
        </div>
      </div>

      {/* Split Workspace: Calendar (7) + Sessions Panel (5) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7">
          <AttendanceMonthlyCalendar
            currentMonth={currentMonthDate}
            onMonthChange={setCurrentMonthDate}
            selectedDate={selectedDate}
            onSelectDate={handleSelectDate}
            onToday={handleToday}
            getDayDots={getDayDots}
            legend={legend}
          />
        </div>

        <div className="lg:col-span-5 rounded-lg border border-border bg-card">
          <Tabs value={panelTab} onValueChange={setPanelTab}>
            <div className="border-b border-border px-4 py-3 sm:px-5">
              <TabsList className="grid w-full grid-cols-2 h-9">
                <TabsTrigger value="day" className="text-xs capitalize tabular-nums">
                  {format(selectedDate, 'EEE, d MMM', { locale })}
                </TabsTrigger>
                <TabsTrigger value="month" className="text-xs tabular-nums">
                  {t('calendar.month', 'Month')} ({monthStats.total})
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="day" className="mt-0">
              {selectedDateClasses.length === 0 ? (
                <div className="px-5 py-10 text-center space-y-3">
                  <p className="text-sm text-muted-foreground text-pretty">
                    {t('attendance.noClassesForDate', 'No classes scheduled for this day')}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={
                      isViewingToday ? () => setPanelTab('month') : handleToday
                    }
                  >
                    {isViewingToday
                      ? t('attendance.monthlyAttendances', 'Attendances')
                      : t('attendance.today', 'Today')}
                  </Button>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {selectedDateClasses.map((cls) => {
                    const count = cls.studentsCount ?? cls.students?.length ?? 0;
                    return (
                      <li
                        key={cls._id}
                        className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: cls.isProcessed
                                  ? SAVED_COLOR
                                  : PENDING_COLOR,
                              }}
                              aria-hidden="true"
                            />
                            <span className="text-sm font-medium text-foreground truncate">
                              {cls.name}
                            </span>
                          </div>
                          <div className="pl-4 text-xs text-muted-foreground tabular-nums">
                            {cls.startTime} · {count} {t('attendance.students')}
                          </div>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          variant={cls.isProcessed ? 'outline' : 'default'}
                          className="h-8 shrink-0 px-3 text-xs"
                          onClick={() => openClassPopup(cls, selectedDate)}
                        >
                          {cls.isProcessed
                            ? t('common.edit', 'Edit')
                            : t('attendance.markAttendance', 'Mark Attendance')}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </TabsContent>

            <TabsContent value="month" className="mt-0">
              <div className="flex items-center justify-between border-b border-border px-4 py-2 sm:px-5">
                <div className="inline-flex gap-1" role="group">
                  <button
                    type="button"
                    aria-pressed={monthFilter === 'all'}
                    onClick={() => setMonthFilter('all')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors',
                      monthFilter === 'all'
                        ? 'bg-muted text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t('common.all', 'All')} ({monthStats.total})
                  </button>
                  <button
                    type="button"
                    aria-pressed={monthFilter === 'pending'}
                    onClick={() => setMonthFilter('pending')}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors',
                      monthFilter === 'pending'
                        ? 'bg-muted text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t('attendance.pending')} ({monthStats.pending})
                  </button>
                </div>
              </div>

              {visibleMonthInstances.length === 0 ? (
                <div className="px-5 py-10 text-center space-y-3">
                  <p className="text-sm text-muted-foreground text-pretty">
                    {t('attendance.noSessionsFound', 'No sessions found for the selected period')}
                  </p>
                  {monthFilter === 'pending' && monthStats.total > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setMonthFilter('all')}
                    >
                      {t('common.all', 'All')}
                    </Button>
                  )}
                </div>
              ) : (
                <ul className="max-h-[420px] divide-y divide-border overflow-y-auto">
                  {visibleMonthInstances.map((inst) => (
                    <li key={`${inst._id}-${inst.dateStr}`}>
                      <button
                        type="button"
                        onClick={() => openClassPopup(inst, inst.date)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-muted/50 sm:px-5"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-sm font-medium text-foreground truncate">
                            {inst.name}
                          </div>
                          <div className="text-xs text-muted-foreground tabular-nums capitalize">
                            {format(inst.date, 'EEE, d MMM', { locale })} · {inst.startTime}
                          </div>
                        </div>

                        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                          <span
                            className="size-2 rounded-full"
                            style={{
                              backgroundColor: inst.isProcessed
                                ? SAVED_COLOR
                                : PENDING_COLOR,
                            }}
                          />
                          {inst.isProcessed
                            ? t('attendance.saved')
                            : t('attendance.pending')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Roll-Call Dialog */}
      <Dialog open={classPopupOpen} onOpenChange={setClassPopupOpen}>
        <DialogContent className="w-[95vw] sm:max-w-3xl max-h-[90dvh] p-0 gap-0 overflow-hidden flex flex-col">
          <DialogHeader className="border-b border-border px-5 py-4 pr-12 text-left">
            <DialogTitle className="text-lg font-semibold text-balance">
              {selectedClass?.name}
            </DialogTitle>
            <DialogDescription className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground tabular-nums">
              {classDate && (
                <span className="capitalize">
                  {format(classDate, 'PPPP', { locale })}
                </span>
              )}
              {!popupLoading && (
                <>
                  <span>·</span>
                  <span>
                    {classAttendance.students.length} {t('attendance.total')}
                  </span>
                  <span>·</span>
                  <span className={cn(absentCount > 0 && 'font-medium text-destructive')}>
                    {absentCount} {t('attendance.absent')}
                  </span>
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {popupLoading ? (
            <div className="space-y-4 p-5">
              <Skeleton className="h-10 w-full" />
              <div className="space-y-2">
                {Array.from({ length: 5 }, (_, i) => (
                  <Skeleton key={i} className="h-11 w-full" />
                ))}
              </div>
            </div>
          ) : (
            <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {/* Session controls: held toggle + native time inputs */}
              {/* ponytail: native <input type="time"> replaces custom 96-slot TimePicker popover */}
              <div className="flex flex-col gap-3 rounded-md border border-border bg-muted/30 p-3.5 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex items-center gap-2.5 sm:pb-2">
                  <Checkbox
                    id="attendance-was-held"
                    checked={classAttendance.wasHeld}
                    onCheckedChange={(checked) =>
                      setClassAttendance((prev) => ({
                        ...prev,
                        wasHeld: Boolean(checked),
                      }))
                    }
                  />
                  <Label
                    htmlFor="attendance-was-held"
                    className="cursor-pointer text-sm font-medium"
                  >
                    {t('attendance.classWasHeld')}
                  </Label>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:w-64">
                  <div className="space-y-1">
                    <Label
                      htmlFor="attendance-start-time"
                      className="text-xs text-muted-foreground"
                    >
                      {t('attendance.startTime')}
                    </Label>
                    <Input
                      id="attendance-start-time"
                      type="time"
                      value={classAttendance.startTime}
                      onChange={(e) =>
                        setClassAttendance((prev) => ({
                          ...prev,
                          startTime: e.target.value,
                        }))
                      }
                      className="h-8 bg-background text-xs tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label
                      htmlFor="attendance-end-time"
                      className="text-xs text-muted-foreground"
                    >
                      {t('attendance.endTime')}
                    </Label>
                    <Input
                      id="attendance-end-time"
                      type="time"
                      value={classAttendance.endTime}
                      onChange={(e) =>
                        setClassAttendance((prev) => ({
                          ...prev,
                          endTime: e.target.value,
                        }))
                      }
                      className="h-8 bg-background text-xs tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Student Roll-Call */}
              <div className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <h3 className="text-sm font-semibold text-foreground">
                    {t('attendance.students')}
                  </h3>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder={t('attendance.searchByName')}
                      value={popupStudentFilter}
                      onChange={(e) => setPopupStudentFilter(e.target.value)}
                      className="h-9 pl-9 text-sm"
                    />
                  </div>
                </div>

                <div className="max-h-[42dvh] divide-y divide-border overflow-y-auto rounded-md border border-border">
                  {filteredPopupStudents.map((student) => (
                    <StudentRow
                      key={student.studentId}
                      student={student}
                      t={t}
                      onToggle={handleToggleAttendance}
                      onNoteChange={handleNoteChange}
                    />
                  ))}

                  {filteredPopupStudents.length === 0 && (
                    <div className="px-4 py-8 text-center space-y-2">
                      <p className="text-sm text-muted-foreground">
                        {t('attendance.noResults')}
                      </p>
                      {popupStudentFilter && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setPopupStudentFilter('')}
                        >
                          {t('common.clear', 'Clear')}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="border-t border-border bg-muted/30 px-5 py-3 flex-row items-center justify-between gap-2">
            <div>
              {isAdmin && isSelectedClassProcessed && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setResetConfirmOpen(true)}
                >
                  {t('common.reset')}
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setClassPopupOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={popupLoading || saving}
                onClick={saveClassAttendance}
              >
                {saving ? t('common.loading') : t('attendance.saveAttendance')}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Destructive Reset Confirmation (replaces window.confirm) */}
      {isAdmin && (
        <AlertDialog open={resetConfirmOpen} onOpenChange={setResetConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t('common.reset')}</AlertDialogTitle>
              <AlertDialogDescription className="text-pretty">
                {t(
                  'attendance.confirmReset',
                  'Are you sure you want to reset the attendance for this class? All marked data and the session record will be permanently deleted.',
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleResetAttendance}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {t('common.reset')}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
