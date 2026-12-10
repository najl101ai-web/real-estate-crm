'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  buildISTTimeSlots,
  getISTMinutesSinceMidnight,
  getTodayISTDateString,
  parseTimeHHMMToMinutes,
} from '@/lib/format';

function splitISTLocalValue(value: string): { datePart: string; timePart: string } {
  const trimmed = value.trim();
  const fullMatch = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/.exec(trimmed);
  if (fullMatch) {
    return { datePart: fullMatch[1], timePart: fullMatch[2] };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { datePart: trimmed, timePart: '' };
  }
  const timeOnlyMatch = /^T(\d{2}:\d{2})(?::\d{2})?$/.exec(trimmed);
  if (timeOnlyMatch) {
    return { datePart: '', timePart: timeOnlyMatch[1] };
  }
  return { datePart: '', timePart: '' };
}

export function IstDateTimePicker({
  idPrefix,
  dateLabel = 'Visit Date (IST) *',
  timeLabel = 'Time Slot (IST) *',
  value,
  onChange,
  disabled = false,
  error,
  initialNowMs,
  compact = false,
}: {
  idPrefix: string;
  dateLabel?: string;
  timeLabel?: string;
  value: string;
  onChange: (nextLocalValue: string) => void;
  disabled?: boolean;
  error?: string;
  initialNowMs?: number;
  compact?: boolean;
}) {
  const [nowMs, setNowMs] = useState<number>(() => initialNowMs ?? Date.now());
  const [clearedNotice, setClearedNotice] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => clearInterval(id);
  }, []);

  const { datePart, timePart } = splitISTLocalValue(value);
  const nowDate = useMemo(() => new Date(nowMs), [nowMs]);
  const todayIST = getTodayISTDateString(nowDate);
  const nowMinutesIST = getISTMinutesSinceMidnight(nowDate);

  const isToday = datePart === todayIST;
  const isPastDate = Boolean(datePart && datePart < todayIST);
  const slots = useMemo(() => buildISTTimeSlots(15), []);

  const hasRemainingTodaySlots = slots.some((s) => s.minutes > nowMinutesIST);

  const timePartMinutes = timePart ? parseTimeHHMMToMinutes(timePart) : null;
  const isCurrentTimeElapsed =
    Boolean(timePart) &&
    (isPastDate || (isToday && timePartMinutes !== null && timePartMinutes <= nowMinutesIST));

  // Include non-grid HH:mm only if it's still in the future
  const displaySlots = useMemo(() => {
    if (!timePart || slots.some((s) => s.value === timePart) || isCurrentTimeElapsed) {
      return slots;
    }
    const mins = parseTimeHHMMToMinutes(timePart);
    if (mins === null) return slots;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const period = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    const customLabel = `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
    return [...slots, { value: timePart, label: customLabel, minutes: mins }].sort(
      (a, b) => a.minutes - b.minutes,
    );
  }, [slots, timePart, isCurrentTimeElapsed]);

  const effectiveTimeSelectValue = isCurrentTimeElapsed ? '' : timePart;

  function handleDateChange(nextDate: string) {
    const liveNowMs = Date.now();
    const liveNow = new Date(liveNowMs);
    const liveToday = getTodayISTDateString(liveNow);
    const liveMinutes = getISTMinutesSinceMidnight(liveNow);
    setNowMs(liveNowMs);

    if (!nextDate) {
      setClearedNotice(null);
      onChange(timePart ? `T${timePart}` : '');
      return;
    }

    if (nextDate < liveToday) {
      setClearedNotice('Past dates cannot be selected.');
      onChange(nextDate);
      return;
    }

    if (nextDate === liveToday && timePart) {
      const mins = parseTimeHHMMToMinutes(timePart);
      if (mins !== null && mins <= liveMinutes) {
        setClearedNotice('Previously chosen time has already elapsed today. Select a future slot.');
        onChange(nextDate);
        return;
      }
    }

    setClearedNotice(null);
    onChange(timePart ? `${nextDate}T${timePart}` : nextDate);
  }

  function handleTimeChange(nextTime: string) {
    setNowMs(Date.now());
    setClearedNotice(null);
    if (!nextTime) {
      onChange(datePart);
      return;
    }
    onChange(datePart ? `${datePart}T${nextTime}` : `T${nextTime}`);
  }

  const invalidClass = error ? 'border-rose-400 focus:border-rose-500' : 'border-slate-300';

  if (compact) {
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            id={`${idPrefix}-date`}
            type="date"
            aria-label={dateLabel}
            min={todayIST}
            disabled={disabled}
            value={datePart}
            onChange={(e) => handleDateChange(e.target.value)}
            className={`rounded-lg border bg-white px-2 py-1 text-xs disabled:opacity-50 ${invalidClass}`}
          />
          <select
            id={`${idPrefix}-time`}
            aria-label={timeLabel}
            disabled={disabled}
            value={effectiveTimeSelectValue}
            onChange={(e) => handleTimeChange(e.target.value)}
            className={`rounded-lg border bg-white px-2 py-1 text-xs disabled:opacity-50 ${invalidClass}`}
          >
            <option value="">
              {isToday && !hasRemainingTodaySlots
                ? 'No slots left today'
                : 'Select future time (IST)'}
            </option>
            {displaySlots.map((slot) => {
              const slotDisabled = isPastDate || (isToday && slot.minutes <= nowMinutesIST);
              return (
                <option key={slot.value} value={slot.value} disabled={slotDisabled}>
                  {slot.label}
                  {slotDisabled ? ' (Elapsed)' : ''}
                </option>
              );
            })}
          </select>
        </div>
        {(error || clearedNotice) && (
          <p role="alert" className="text-[11px] font-medium text-rose-700">
            {error ?? clearedNotice}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <label
            htmlFor={`${idPrefix}-date`}
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            {dateLabel}
          </label>
          <input
            id={`${idPrefix}-date`}
            type="date"
            aria-required="true"
            aria-invalid={Boolean(error)}
            min={todayIST}
            disabled={disabled}
            value={datePart}
            onChange={(e) => handleDateChange(e.target.value)}
            className={`w-full rounded-lg border bg-white px-3 py-2 text-xs disabled:opacity-50 ${invalidClass}`}
          />
        </div>

        <div>
          <label
            htmlFor={`${idPrefix}-time`}
            className="mb-1 block text-xs font-semibold text-slate-700"
          >
            {timeLabel}
          </label>
          <select
            id={`${idPrefix}-time`}
            aria-required="true"
            aria-invalid={Boolean(error)}
            disabled={disabled}
            value={effectiveTimeSelectValue}
            onChange={(e) => handleTimeChange(e.target.value)}
            className={`w-full rounded-lg border bg-white px-3 py-2 text-xs disabled:opacity-50 ${invalidClass}`}
          >
            <option value="">
              {isToday && !hasRemainingTodaySlots
                ? 'No slots left today — pick a future date'
                : '— Select time slot (IST) —'}
            </option>
            {displaySlots.map((slot) => {
              const slotDisabled = isPastDate || (isToday && slot.minutes <= nowMinutesIST);
              return (
                <option key={slot.value} value={slot.value} disabled={slotDisabled}>
                  {slot.label}
                  {slotDisabled ? ' (Elapsed)' : ''}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      {isToday && !hasRemainingTodaySlots && !error && (
        <p className="text-[11px] font-medium text-amber-800">
          No remaining time slots today in IST. Please select tomorrow or a later date.
        </p>
      )}
      {(error || clearedNotice) && (
        <p role="alert" className="text-[11px] font-medium text-rose-700">
          {error ?? clearedNotice}
        </p>
      )}
    </div>
  );
}
