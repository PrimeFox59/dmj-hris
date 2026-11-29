import React, { useState, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  Check,
  X,
  RotateCcw,
  Sparkles,
  SlidersHorizontal,
  Plus
} from 'lucide-react';
import { formatLocalYMD } from '../utils/workDateHelper';

interface LeaveCalendarDatePickerProps {
  selectedDates: string[];
  onChange: (dates: string[]) => void;
  // Manual date fallback bindings for bi-directional sync
  startDate?: string;
  endDate?: string;
  daysCount?: number;
  onManualStartDateChange?: (val: string) => void;
  onManualEndDateChange?: (val: string) => void;
  onManualDaysCountChange?: (val: number) => void;
  accentColor?: 'orange' | 'teal' | 'indigo';
  disabled?: boolean;
  weeklyOffDays?: number[];
}

const MONTH_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const DAY_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

export const LeaveCalendarDatePicker: React.FC<LeaveCalendarDatePickerProps> = ({
  selectedDates,
  onChange,
  startDate,
  endDate,
  daysCount,
  onManualStartDateChange,
  onManualEndDateChange,
  onManualDaysCountChange,
  accentColor = 'orange',
  disabled = false,
  weeklyOffDays = [0, 6]
}) => {
  // Today in Jakarta time
  const todayStr = useMemo(() => {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  }, []);

  // Determine initial calendar viewing month/year from first selected date or today
  const initialDateObj = useMemo(() => {
    if (selectedDates.length > 0) {
      const parts = selectedDates[0].split('-').map(Number);
      if (parts.length === 3) return new Date(parts[0], parts[1] - 1, parts[2]);
    }
    const todayParts = todayStr.split('-').map(Number);
    return new Date(todayParts[0], todayParts[1] - 1, todayParts[2]);
  }, [selectedDates, todayStr]);

  const [viewYear, setViewYear] = useState<number>(initialDateObj.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialDateObj.getMonth()); // 0-indexed
  const [showManualInputs, setShowManualInputs] = useState<boolean>(false);
  const [rangeSelectionStart, setRangeSelectionStart] = useState<string | null>(null);

  // Month navigation
  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(prev => prev - 1);
    } else {
      setViewMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(prev => prev + 1);
    } else {
      setViewMonth(prev => prev + 1);
    }
  };

  const handleJumpToToday = () => {
    const todayParts = todayStr.split('-').map(Number);
    setViewYear(todayParts[0]);
    setViewMonth(todayParts[1] - 1);
  };

  // Calendar Grid Days Calculation
  const calendarCells = useMemo(() => {
    const firstDayIndex = new Date(viewYear, viewMonth, 1).getDay(); // 0 = Minggu
    const mondayFirstCol = (firstDayIndex + 6) % 7; // 0 = Senin ... 6 = Minggu
    const totalDaysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells: {
      isBlank: boolean;
      dayNumber?: number;
      dateStr?: string;
      isWeekend?: boolean;
      isToday?: boolean;
      isSelected?: boolean;
    }[] = [];

    // Preceding blank cells
    for (let i = 0; i < mondayFirstCol; i++) {
      cells.push({ isBlank: true });
    }

    // Days in Month
    for (let d = 1; d <= totalDaysInMonth; d++) {
      const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dayDate = new Date(viewYear, viewMonth, d);
      const dayOfWeek = dayDate.getDay();
      const isWeekend = weeklyOffDays.includes(dayOfWeek);
      const isToday = dateStr === todayStr;
      const isSelected = selectedDates.includes(dateStr);

      cells.push({
        isBlank: false,
        dayNumber: d,
        dateStr,
        isWeekend,
        isToday,
        isSelected
      });
    }

    return cells;
  }, [viewYear, viewMonth, todayStr, selectedDates, weeklyOffDays]);

  // Toggle single date
  const handleDateClick = (dateStr: string) => {
    if (disabled) return;

    if (rangeSelectionStart) {
      // Range mode selection: from rangeSelectionStart to dateStr
      const start = rangeSelectionStart < dateStr ? rangeSelectionStart : dateStr;
      const end = rangeSelectionStart < dateStr ? dateStr : rangeSelectionStart;

      const newDatesSet = new Set(selectedDates);
      const cur = new Date(start + 'T00:00:00');
      const endD = new Date(end + 'T00:00:00');

      while (cur <= endD) {
        newDatesSet.add(formatLocalYMD(cur));
        cur.setDate(cur.getDate() + 1);
      }

      setRangeSelectionStart(null);
      onChange(Array.from(newDatesSet).sort());
      return;
    }

    if (selectedDates.includes(dateStr)) {
      // Deselect
      const filtered = selectedDates.filter(d => d !== dateStr);
      onChange(filtered.sort());
    } else {
      // Select
      const updated = [...selectedDates, dateStr].sort();
      onChange(updated);
    }
  };

  // Remove single date tag
  const handleRemoveDate = (dateStr: string) => {
    if (disabled) return;
    const filtered = selectedDates.filter(d => d !== dateStr);
    onChange(filtered.sort());
  };

  // Quick Shortcuts
  const handleSelectToday = () => {
    if (disabled) return;
    if (!selectedDates.includes(todayStr)) {
      onChange([...selectedDates, todayStr].sort());
    }
  };

  const handleSelectTomorrow = () => {
    if (disabled) return;
    const tom = new Date(todayStr + 'T00:00:00');
    tom.setDate(tom.getDate() + 1);
    const tomStr = formatLocalYMD(tom);
    if (!selectedDates.includes(tomStr)) {
      onChange([...selectedDates, tomStr].sort());
    }
  };

  const handleClearAll = () => {
    if (disabled) return;
    onChange([]);
    setRangeSelectionStart(null);
  };

  // Format chip label
  const formatChipLabel = (dStr: string) => {
    const d = new Date(dStr + 'T00:00:00');
    if (isNaN(d.getTime())) return dStr;
    const dayName = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'][d.getDay()];
    const day = d.getDate();
    const month = MONTH_NAMES[d.getMonth()]?.slice(0, 3) || '';
    return `${dayName}, ${day} ${month}`;
  };

  // Color mappings
  const colorMap = {
    orange: {
      bgActive: 'bg-[#FF6B00]',
      borderActive: 'border-orange-600',
      textActive: 'text-white',
      badgeBg: 'bg-orange-50 text-orange-800 border-orange-200',
      ring: 'ring-orange-500/30',
      todayRing: 'border-[#FF6B00] text-[#FF6B00]'
    },
    teal: {
      bgActive: 'bg-teal-600',
      borderActive: 'border-teal-700',
      textActive: 'text-white',
      badgeBg: 'bg-teal-50 text-teal-800 border-teal-200',
      ring: 'ring-teal-500/30',
      todayRing: 'border-teal-600 text-teal-700'
    },
    indigo: {
      bgActive: 'bg-indigo-600',
      borderActive: 'border-indigo-700',
      textActive: 'text-white',
      badgeBg: 'bg-indigo-50 text-indigo-800 border-indigo-200',
      ring: 'ring-indigo-500/30',
      todayRing: 'border-indigo-600 text-indigo-700'
    }
  }[accentColor];

  return (
    <div className="space-y-2.5 p-3 rounded-2xl bg-white border border-slate-200 shadow-2xs">
      {/* Header Bar */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-orange-100/70 border border-orange-200 flex items-center justify-center text-[#FF6B00]">
            <Calendar className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <span>Pilih Tanggal Cuti (Kalender Interaktif)</span>
            </div>
            <span className="text-[10px] text-slate-500 block">
              Klik tanggal pada kalender untuk memilih hari cuti yang diinginkan
            </span>
          </div>
        </div>

        {/* Selected Days Counter Badge */}
        <div className="flex items-center gap-1.5">
          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold font-mono-code border ${colorMap.badgeBg}`}>
            {selectedDates.length > 0 ? (
              <><b>{selectedDates.length}</b> Hari Dipilih</>
            ) : (
              <span className="text-slate-400">Belum ada hari dipilih</span>
            )}
          </span>
        </div>
      </div>

      {/* Month Navigator & Quick Range Trigger */}
      <div className="flex items-center justify-between pt-0.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handlePrevMonth}
            disabled={disabled}
            className="w-7 h-7 rounded-lg border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 transition-colors cursor-pointer"
            title="Bulan Sebelumnya"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-bold text-xs text-slate-800 px-2 min-w-[130px] text-center font-mono-code">
            {MONTH_NAMES[viewMonth]} {viewYear}
          </span>
          <button
            type="button"
            onClick={handleNextMonth}
            disabled={disabled}
            className="w-7 h-7 rounded-lg border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-600 transition-colors cursor-pointer"
            title="Bulan Berikutnya"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleJumpToToday}
            className="text-[10.5px] font-medium text-slate-500 hover:text-slate-800 px-2 py-1 rounded-md border border-slate-200 hover:bg-slate-50 transition-colors ml-1 cursor-pointer"
          >
            Bulan Ini
          </button>
        </div>

        {/* Quick Range / Helper */}
        <div className="flex items-center gap-1 text-[10.5px]">
          <button
            type="button"
            onClick={() => setRangeSelectionStart(prev => prev ? null : (selectedDates[0] || todayStr))}
            className={`px-2 py-1 rounded-lg border font-semibold transition-all cursor-pointer ${
              rangeSelectionStart
                ? 'bg-amber-100 text-amber-900 border-amber-300 ring-2 ring-amber-400/20'
                : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
            }`}
            title="Klik tanggal awal lalu klik tanggal akhir untuk memilih rentang sekaligus"
          >
            {rangeSelectionStart ? `Pilih Tanggal Akhir...` : `+ Pilih Rentang`}
          </button>
          {selectedDates.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-rose-50 hover:text-rose-700 text-slate-500 transition-colors cursor-pointer"
              title="Reset Semua Pilihan"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {rangeSelectionStart && (
        <div className="px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-center justify-between animate-in fade-in">
          <span>Mode Rentang Aktif: Titik awal <b>{formatChipLabel(rangeSelectionStart)}</b>. Klik tanggal kedua untuk memilih seluruh hari di antaranya.</span>
          <button
            type="button"
            onClick={() => setRangeSelectionStart(null)}
            className="text-amber-700 hover:text-amber-950 font-bold ml-2 underline cursor-pointer"
          >
            Batal
          </button>
        </div>
      )}

      {/* Calendar Grid */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/50 p-2">
        {/* Days Header */}
        <div className="grid grid-cols-7 gap-1 text-center mb-1">
          {DAY_HEADERS.map((day, idx) => {
            const dayOfWeek = (idx + 1) % 7;
            const isWeekend = weeklyOffDays.includes(dayOfWeek);
            return (
              <div
                key={day}
                className={`text-[10px] font-bold uppercase py-1 ${
                  isWeekend ? 'text-rose-500' : 'text-slate-500'
                }`}
              >
                {day}
              </div>
            );
          })}
        </div>

        {/* Days Cells */}
        <div className="grid grid-cols-7 gap-1">
          {calendarCells.map((cell, idx) => {
            if (cell.isBlank) {
              return <div key={`blank-${idx}`} className="h-8 rounded-lg" />;
            }

            const { dayNumber, dateStr, isWeekend, isToday, isSelected } = cell;
            const isRangeAnchor = rangeSelectionStart === dateStr;

            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => handleDateClick(dateStr!)}
                disabled={disabled}
                className={`h-8 rounded-lg text-xs font-mono-code font-bold transition-all flex items-center justify-center relative cursor-pointer select-none ${
                  isSelected
                    ? `${colorMap.bgActive} ${colorMap.textActive} shadow-xs scale-102 ring-2 ${colorMap.ring}`
                    : isRangeAnchor
                    ? 'bg-amber-400 text-amber-950 ring-2 ring-amber-500'
                    : isToday
                    ? `bg-white border-2 ${colorMap.todayRing} hover:bg-slate-100 font-black`
                    : isWeekend
                    ? 'bg-rose-50/50 hover:bg-rose-100/60 text-rose-700 border border-rose-100/80'
                    : 'bg-white hover:bg-slate-100 text-slate-800 border border-slate-200'
                }`}
                title={`${dateStr} ${isSelected ? '(Terpilih)' : ''}`}
              >
                <span>{dayNumber}</span>
                {isSelected && (
                  <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-white" />
                )}
                {isToday && !isSelected && (
                  <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-[#FF6B00]" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Dates Chips Carousel */}
      {selectedDates.length > 0 ? (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="font-semibold text-slate-600">Daftar Hari Cuti Terpilih:</span>
            <span className="text-slate-400 font-mono-code">{selectedDates[0]} s/d {selectedDates[selectedDates.length - 1]}</span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1 rounded-xl bg-slate-50 border border-slate-200">
            {selectedDates.map(dStr => (
              <span
                key={dStr}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-bold font-mono-code border shadow-2xs ${colorMap.badgeBg}`}
              >
                <span>{formatChipLabel(dStr)}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveDate(dStr);
                  }}
                  className="w-3.5 h-3.5 rounded-full hover:bg-black/10 flex items-center justify-center text-slate-600 hover:text-rose-700 cursor-pointer transition-colors"
                  title="Hapus tanggal ini"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="py-2 px-3 rounded-xl bg-amber-50/80 border border-amber-200 text-amber-900 text-xs flex items-center justify-between">
          <span>⚠️ Belum ada hari yang dipilih. Klik tanggal di atas untuk menentukan hari cuti.</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleSelectToday}
              className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-amber-300 hover:bg-amber-100 transition-colors cursor-pointer"
            >
              + Hari Ini
            </button>
            <button
              type="button"
              onClick={handleSelectTomorrow}
              className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-amber-300 hover:bg-amber-100 transition-colors cursor-pointer"
            >
              + Besok
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Manual Input Fallback */}
      <div className="pt-1 border-t border-slate-100">
        <button
          type="button"
          onClick={() => setShowManualInputs(prev => !prev)}
          className="text-[10.5px] text-slate-500 hover:text-slate-800 font-semibold flex items-center gap-1 cursor-pointer transition-colors"
        >
          <SlidersHorizontal className="w-3 h-3" />
          <span>{showManualInputs ? 'Sembunyikan Input Tanggal Manual' : 'Opsi Input Tanggal Manual / Rentang Standar'}</span>
        </button>

        {showManualInputs && onManualStartDateChange && onManualEndDateChange && onManualDaysCountChange && (
          <div className="grid grid-cols-3 gap-2 mt-2 p-2 rounded-xl bg-slate-50 border border-slate-200 animate-in fade-in">
            <div>
              <label className="text-[9.5px] font-bold text-slate-600 uppercase block mb-0.5">Tanggal Mulai</label>
              <input
                type="date"
                value={startDate || ''}
                onChange={e => onManualStartDateChange(e.target.value)}
                className="w-full glass-input rounded-lg px-2 py-1 text-xs text-slate-800 bg-white font-mono-code"
              />
            </div>
            <div>
              <label className="text-[9.5px] font-bold text-slate-600 uppercase block mb-0.5">Tanggal Akhir</label>
              <input
                type="date"
                value={endDate || ''}
                onChange={e => onManualEndDateChange(e.target.value)}
                className="w-full glass-input rounded-lg px-2 py-1 text-xs text-slate-800 bg-white font-mono-code"
              />
            </div>
            <div>
              <label className="text-[9.5px] font-bold text-slate-600 uppercase block mb-0.5">Jumlah Hari</label>
              <input
                type="number"
                min={1}
                max={60}
                value={daysCount || selectedDates.length || 1}
                onChange={e => onManualDaysCountChange(Number(e.target.value))}
                className="w-full glass-input rounded-lg px-2 py-1 text-xs text-slate-800 font-mono-code font-bold bg-white"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
