import { useEffect, useMemo, useState } from 'react';
import type * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { reduceMillerIndices } from '../core/index';
import type {
  CrystalDiagnostics,
  CrystalSystem,
  MillerIndices,
  SimpleFormInput,
} from '../core/index';
import { MillerLabel, buildStructuredMillerLabel } from '../viewer/index';
import type { NegativeIndexStyle, ZoneOverlayItem } from '../viewer/index';
import { FORM_COLOR_PALETTE } from './mincrystParser';

/** Входные свойства единой панели управления простыми формами `{hkl}`, диагностикой и поясами `[uvw]`. */
export interface FormsAndZonesPanelProps {
  /** Список простых кристаллографических форм `{hkl}` кристалла. */
  readonly forms: readonly SimpleFormInput[];
  /** Список пользовательских кристаллографических поясов `[uvw]` на стереограмме. */
  readonly zones: readonly ZoneOverlayItem[];
  /** Активная кристаллографическая сингония (для форматирования `{hkl}` / `{hkil}`). */
  readonly crystalSystem: CrystalSystem;
  /** Использовать ли четырёхиндексные символы Бравэ — Миллера `{hkil}` для `trigonal` / `hexagonal`. */
  readonly useBravaisMillerLabels: boolean;
  /** Стиль отображения отрицательных индексов Миллера (`'overline'` или `'minus'`, по умолчанию `'overline'`). */
  readonly negativeIndexStyle?: NegativeIndexStyle;
  /** Сводная диагностика замкнутости, ячейки и поглощённых форм из математического ядра. */
  readonly diagnostics: CrystalDiagnostics;
  /** Карта `formId -> кратность` для видимых простых форм. */
  readonly formMultiplicityMap: Readonly<Record<string, number>>;
  /** Обработчик добавления новой простой формы `{hkl}`. */
  readonly onAddForm: (
    hkl: MillerIndices,
    distance: number,
    color: string,
  ) => void;
  /** Обработчик переключения видимости простой формы. */
  readonly onToggleFormVisibility: (formId: string) => void;
  /** Обработчик изменения центрального расстояния `D` простой формы. */
  readonly onChangeFormDistance: (formId: string, distance: number) => void;
  /** Обработчик изменения цвета граней простой формы. */
  readonly onChangeFormColor: (formId: string, color: string) => void;
  /** Обработчик удаления простой формы. */
  readonly onRemoveForm: (formId: string) => void;
  /** Обработчик сброса списка простых форм к активному пресету. */
  readonly onResetForms: () => void;
  /** Обработчик открытия модального окна импорта таблиц JCPDS / MINCRYST. */
  readonly onOpenMincrystImport: () => void;
  /** Обработчик автодобавления закрывающих простых форм в 1 клик. */
  readonly onAutoCloseCrystal: () => void;
  /** Обработчик добавления нового кристаллографического пояса `[uvw]`. */
  readonly onAddZone: (uvw: MillerIndices, color: string) => void;
  /** Обработчик переключения видимости дуги пояса на стереограмме. */
  readonly onToggleZone: (zoneId: string) => void;
  /** Обработчик удаления кристаллографического пояса. */
  readonly onRemoveZone: (zoneId: string) => void;
}

/** Палитра контрастных цветов для дуг кристаллографических поясов `[uvw]`. */
const ZONE_COLOR_PALETTE: readonly string[] = [
  '#0ea5e9',
  '#8b5cf6',
  '#f97316',
  '#14b8a6',
  '#e11d48',
];
/** Минимальное значение ползунка центрального расстояния `D`. */
const SLIDER_MIN_DISTANCE = 0.1;
/** Регулярное выражение для замены Unicode-минусов и тире на ASCII-дефис `'-'`. */
const UNICODE_MINUS_REGEX = /[−–—\u2212]/g;
/** Регулярное выражение проверки стандартного 6-значного HEX-цвета для `<input type="color">`. */
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

/** Преобразует строковый ввод в число с поддержкой запятой и Unicode-минуса (`NaN` для пустой строки). */
function parseInputNumber(raw: string): number {
  const normalized = raw
    .trim()
    .replace(UNICODE_MINUS_REGEX, '-')
    .replace(',', '.');
  if (normalized.length === 0) {
    return Number.NaN;
  }
  return Number(normalized);
}

/** Гарантирует валидный `#rrggbb`-формат значения для нативного `<input type="color">`. */
function normalizeColorInputHex(
  color: string,
  fallback: string = '#3b82f6',
): string {
  return HEX_COLOR_REGEX.test(color) ? color.toLowerCase() : fallback;
}

/** Форматирует подпись кристаллографического пояса в виде `[u v w]`. */
function formatZoneChipLabel(uvw: MillerIndices): string {
  return `[${uvw[0]} ${uvw[1]} ${uvw[2]}]`;
}

/**
 * Единая карточка управления простыми кристаллографическими формами `{hkl}`,
 * блоком диагностики замкнутости многогранника Вульфа и дугами поясов `[uvw]`.
 */
export function FormsAndZonesPanel({
  forms,
  zones,
  crystalSystem,
  useBravaisMillerLabels,
  negativeIndexStyle = 'overline',
  diagnostics,
  formMultiplicityMap,
  onAddForm,
  onToggleFormVisibility,
  onChangeFormDistance,
  onChangeFormColor,
  onRemoveForm,
  onResetForms,
  onOpenMincrystImport,
  onAutoCloseCrystal,
  onAddZone,
  onToggleZone,
  onRemoveZone,
}: FormsAndZonesPanelProps): React.JSX.Element {
  // Черновые поля добавления новой простой формы {hkl}
  const [newH, setNewH] = useState<string>('');
  const [newK, setNewK] = useState<string>('');
  const [newL, setNewL] = useState<string>('');
  const [newDistance, setNewDistance] = useState<string>('1.0');
  const [customFormColor, setCustomFormColor] = useState<{
    readonly forCount: number;
    readonly color: string;
  } | null>(null);
  const [formValidationError, setFormValidationError] = useState<string | null>(
    null,
  );
  // Локальный черновик точного ручного ввода D для сфокусированной строки формы
  const [editingDistance, setEditingDistance] = useState<{
    readonly formId: string;
    readonly draft: string;
  } | null>(null);
  // Зафиксированная на время перетаскивания верхняя граница ползунка D
  const [lockedSliderMax, setLockedSliderMax] = useState<number | null>(null);
  // Черновые поля добавления нового пояса [uvw]
  const [newU, setNewU] = useState<string>('');
  const [newV, setNewV] = useState<string>('');
  const [newW, setNewW] = useState<string>('');
  const [zoneValidationError, setZoneValidationError] = useState<string | null>(
    null,
  );

  const naturalSliderMax = useMemo((): number => {
    const maxFormDist = forms.reduce(
      (acc, form) => Math.max(acc, form.distance),
      1.0,
    );
    return Math.max(3.0, Math.ceil(maxFormDist * 1.35 * 2) / 2);
  }, [forms]);

  const sliderMax = lockedSliderMax ?? naturalSliderMax;
  const sliderStep = sliderMax > 10 ? 0.1 : 0.05;

  // Снятие блокировки диапазона ползунка после завершения перетаскивания
  useEffect(() => {
    if (lockedSliderMax === null) {
      return undefined;
    }
    const handlePointerEnd = (): void => {
      setLockedSliderMax(null);
    };
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    return () => {
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
  }, [lockedSliderMax]);

  const autoPaletteColor =
    FORM_COLOR_PALETTE[forms.length % FORM_COLOR_PALETTE.length] ?? '#3b82f6';
  const effectiveNewFormColor =
    customFormColor !== null && customFormColor.forCount === forms.length
      ? customFormColor.color
      : autoPaletteColor;

  const degenerateFormIdSet = useMemo(
    () => new Set<string>(diagnostics.degenerateFormIds),
    [diagnostics.degenerateFormIds],
  );

  const handleAddFormSubmit = (e: React.FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const hNum = parseInputNumber(newH);
    const kNum = parseInputNumber(newK);
    const lNum = parseInputNumber(newL);
    let reducedHkl: MillerIndices;
    try {
      reducedHkl = reduceMillerIndices([hNum, kNum, lNum]);
    } catch (err: unknown) {
      if (
        newH.trim().length === 0 ||
        newK.trim().length === 0 ||
        newL.trim().length === 0
      ) {
        setFormValidationError(
          'Заполните все три целых индекса Миллера (h, k, l).',
        );
      } else {
        setFormValidationError(
          err instanceof Error
            ? err.message
            : 'Индексы Миллера (h, k, l) должны быть целыми числами, не равными (0, 0, 0).',
        );
      }
      return;
    }
    const distNum = parseInputNumber(newDistance);
    if (!Number.isFinite(distNum) || distNum <= 0) {
      setFormValidationError(
        'Центральное расстояние D должно быть конечным положительным числом (D > 0).',
      );
      return;
    }
    const cleanDistance = Math.round(distNum * 10000) / 10000;
    setFormValidationError(null);
    setCustomFormColor(null);
    onAddForm(reducedHkl, cleanDistance, effectiveNewFormColor);
    setNewH('');
    setNewK('');
    setNewL('');
  };

  const handleAddZoneSubmit = (e: React.FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const uNum = parseInputNumber(newU);
    const vNum = parseInputNumber(newV);
    const wNum = parseInputNumber(newW);
    let reducedUvw: MillerIndices;
    try {
      reducedUvw = reduceMillerIndices([uNum, vNum, wNum]);
    } catch (err: unknown) {
      if (
        newU.trim().length === 0 ||
        newV.trim().length === 0 ||
        newW.trim().length === 0
      ) {
        setZoneValidationError(
          'Заполните все три целых индекса оси пояса [u, v, w].',
        );
      } else {
        setZoneValidationError(
          err instanceof Error
            ? err.message
            : 'Индексы оси пояса [u, v, w] должны быть целыми числами, не равными [0, 0, 0].',
        );
      }
      return;
    }
    const nextZoneColor =
      ZONE_COLOR_PALETTE[zones.length % ZONE_COLOR_PALETTE.length] ?? '#0ea5e9';
    setZoneValidationError(null);
    onAddZone(reducedUvw, nextZoneColor);
    setNewU('');
    setNewV('');
    setNewW('');
  };

  const handleSliderDistanceChange = (
    formId: string,
    rawValue: string,
  ): void => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return;
    }
    setEditingDistance(null);
    onChangeFormDistance(formId, Math.round(parsed * 100) / 100);
  };

  const handleManualDistanceChange = (
    formId: string,
    rawValue: string,
  ): void => {
    setEditingDistance({ formId, draft: rawValue });
    const parsed = parseInputNumber(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return;
    }
    onChangeFormDistance(formId, Math.round(parsed * 10000) / 10000);
  };

  const canAutoClose =
    !diagnostics.isClosed && diagnostics.suggestedClosingForms.length > 0;
  const hasDiagnosticIssues =
    diagnostics.warnings.length > 0 || !diagnostics.isClosed;

  return (
    <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
      {/* Раздел 1 — Простые формы {hkl} и диагностика */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Простые формы кристалла
            </h3>
            <p className="text-xs text-slate-500">
              Добавляйте формы {'{hkl}'} и регулируйте центральные расстояния D
              по конструкции Вульфа
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenMincrystImport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-100 cursor-pointer"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-blue-600" />
              Импорт MINCRYST
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingDistance(null);
                setLockedSliderMax(null);
                setFormValidationError(null);
                setCustomFormColor(null);
                onResetForms();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Сбросить
            </button>
          </div>
        </div>

        {/* Строка добавления новой простой формы */}
        <form
          onSubmit={handleAddFormSubmit}
          className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/90 bg-slate-50/70 p-2.5"
        >
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              step="1"
              value={newH}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setNewH(e.target.value);
                if (formValidationError !== null) {
                  setFormValidationError(null);
                }
              }}
              placeholder="h"
              aria-label="Индекс Миллера h новой формы"
              className="w-14 rounded-md border border-slate-200 bg-white px-2 py-1 text-center font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none"
            />
            <input
              type="number"
              step="1"
              value={newK}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setNewK(e.target.value);
                if (formValidationError !== null) {
                  setFormValidationError(null);
                }
              }}
              placeholder="k"
              aria-label="Индекс Миллера k новой формы"
              className="w-14 rounded-md border border-slate-200 bg-white px-2 py-1 text-center font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none"
            />
            <input
              type="number"
              step="1"
              value={newL}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setNewL(e.target.value);
                if (formValidationError !== null) {
                  setFormValidationError(null);
                }
              }}
              placeholder="l"
              aria-label="Индекс Миллера l новой формы"
              className="w-14 rounded-md border border-slate-200 bg-white px-2 py-1 text-center font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span className="font-mono font-semibold text-slate-500">D</span>
            <input
              type="number"
              step="0.05"
              min="0.05"
              value={newDistance}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setNewDistance(e.target.value);
                if (formValidationError !== null) {
                  setFormValidationError(null);
                }
              }}
              aria-label="Центральное расстояние D новой формы"
              className="w-20 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none"
            />
          </label>
          <label
            className="relative inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full ring-1 ring-slate-900/20 transition-transform hover:scale-105 focus-within:ring-2 focus-within:ring-blue-500"
            style={{ backgroundColor: effectiveNewFormColor }}
            title="Цвет новой простой формы"
          >
            <input
              type="color"
              value={normalizeColorInputHex(effectiveNewFormColor)}
              aria-label="Цвет новой простой формы"
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setCustomFormColor({
                  forCount: forms.length,
                  color: e.target.value,
                });
              }}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
          <button
            type="submit"
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-blue-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Добавить
          </button>
        </form>

        {formValidationError !== null && (
          <div
            role="alert"
            className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
            <span>{formValidationError}</span>
          </div>
        )}

        {/* Список существующих простых форм */}
        {forms.length > 0 ? (
          <div className="mt-2 divide-y divide-slate-100">
            {forms.map((form) => {
              const formPlainText = buildStructuredMillerLabel(
                form.hkl,
                crystalSystem,
                useBravaisMillerLabels,
                'form',
                negativeIndexStyle,
              ).plainText;
              const multiplicity = form.visible
                ? formMultiplicityMap[form.id]
                : undefined;
              const isDegenerate = degenerateFormIdSet.has(form.id);
              const sliderValue = Math.min(
                sliderMax,
                Math.max(SLIDER_MIN_DISTANCE, form.distance),
              );
              const isEditingThisDistance =
                editingDistance !== null && editingDistance.formId === form.id;
              const numberInputValue = isEditingThisDistance
                ? editingDistance.draft
                : String(form.distance);

              return (
                <div
                  key={form.id}
                  className={`grid grid-cols-1 sm:grid-cols-[260px_minmax(0,1fr)] items-center gap-2.5 py-2.5 ${
                    form.visible ? '' : 'opacity-60'
                  }`}
                >
                  {/* Колонка 1 (фиксированная на sm+): видимость + цвет + {hkl} + кратность + компактный бейдж поглощения */}
                  <div className="flex items-center gap-2 min-w-0 h-8">
                    <button
                      type="button"
                      onClick={() => {
                        onToggleFormVisibility(form.id);
                      }}
                      aria-label={
                        form.visible
                          ? `Скрыть форму ${formPlainText}`
                          : `Показать форму ${formPlainText}`
                      }
                      title={
                        form.visible
                          ? 'Скрыть простую форму'
                          : 'Включить простую форму'
                      }
                      className="shrink-0 rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                    >
                      {form.visible ? (
                        <Eye className="h-3.5 w-3.5 text-blue-600" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                      )}
                    </button>
                    <label
                      className="relative inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full ring-1 ring-slate-900/20 transition-transform hover:scale-110 focus-within:ring-2 focus-within:ring-blue-500"
                      style={{ backgroundColor: form.color }}
                      title={`Изменить цвет формы ${formPlainText}`}
                    >
                      <input
                        type="color"
                        value={normalizeColorInputHex(form.color)}
                        aria-label={`Цвет формы ${formPlainText}`}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                          onChangeFormColor(form.id, e.target.value);
                        }}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      />
                    </label>
                    <MillerLabel
                      hkl={form.hkl}
                      system={crystalSystem}
                      useBravaisMiller={useBravaisMillerLabels}
                      brackets="form"
                      negativeStyle={negativeIndexStyle}
                      className="font-mono text-sm font-semibold text-slate-900"
                    />
                    {multiplicity !== undefined && (
                      <span
                        className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 tabular-nums"
                        title={`Кратность простой формы: ${multiplicity}`}
                      >
                        ×{multiplicity}
                      </span>
                    )}
                    {isDegenerate && (
                      <span
                        title="Форма полностью поглощена другими гранями"
                        className="ml-auto shrink-0 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800"
                      >
                        Погл.
                      </span>
                    )}
                  </div>

                  {/* Колонка 2: ползунок D + точное числовое поле D + удаление */}
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="shrink-0 font-mono text-xs text-slate-500">
                      D
                    </span>
                    <input
                      type="range"
                      min={SLIDER_MIN_DISTANCE}
                      max={sliderMax}
                      step={sliderStep}
                      disabled={!form.visible}
                      value={sliderValue}
                      aria-label={`Ползунок расстояния D для формы ${formPlainText}`}
                      onPointerDown={() => {
                        setLockedSliderMax(sliderMax);
                      }}
                      onBlur={() => {
                        setLockedSliderMax(null);
                      }}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                        handleSliderDistanceChange(form.id, e.target.value);
                      }}
                      className="h-1.5 min-w-0 flex-1 accent-blue-600 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <input
                      type="number"
                      step="0.05"
                      min="0.05"
                      disabled={!form.visible}
                      value={numberInputValue}
                      aria-label={`Точное расстояние D для формы ${formPlainText}`}
                      onFocus={() => {
                        setEditingDistance({
                          formId: form.id,
                          draft: String(form.distance),
                        });
                      }}
                      onBlur={() => {
                        setEditingDistance(null);
                      }}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                        handleManualDistanceChange(form.id, e.target.value);
                      }}
                      className="w-20 shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (isEditingThisDistance) {
                          setEditingDistance(null);
                        }
                        onRemoveForm(form.id);
                      }}
                      aria-label={`Удалить форму ${formPlainText}`}
                      title={`Удалить форму ${formPlainText}`}
                      className="shrink-0 rounded-md border border-slate-200 bg-white p-1.5 text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/50 px-3 py-4 text-center text-xs text-slate-500">
            Список простых форм пуст. Добавьте форму {'{hkl}'} выше или нажмите
            «Импорт MINCRYST».
          </div>
        )}

        {/* Блок диагностики и автозамыкания */}
        {hasDiagnosticIssues ? (
          <div className="mt-3 rounded-lg border border-amber-300/90 bg-amber-50/90 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-[220px] flex-1 items-start gap-2 text-xs text-amber-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                {diagnostics.warnings.length > 0 ? (
                  <ul className="space-y-1">
                    {diagnostics.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                ) : (
                  <p>Кристалл не замкнут (открытая комбинация форм).</p>
                )}
              </div>
              {canAutoClose && (
                <button
                  type="button"
                  onClick={onAutoCloseCrystal}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-700 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Закрыть в 1 клик
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              Многогранник замкнут, все активные простые формы выходят на
              поверхность кристалла.
            </span>
          </div>
        )}
      </div>

      {/* Раздел 2 — Кристаллографические пояса [uvw] */}
      <div className="border-t border-slate-100 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-semibold text-slate-800">
              Кристаллографические пояса [uvw]
            </h4>
            <p className="text-[11px] text-slate-500">
              Дуги больших кругов зон на гномостереографической проекции
            </p>
          </div>
          <form
            onSubmit={handleAddZoneSubmit}
            className="flex flex-wrap items-center gap-1.5"
          >
            <input
              type="number"
              step="1"
              value={newU}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setNewU(e.target.value);
                if (zoneValidationError !== null) {
                  setZoneValidationError(null);
                }
              }}
              placeholder="u"
              aria-label="Индекс пояса u"
              className="w-13 rounded-md border border-slate-200 bg-slate-50/70 px-2 py-1 text-center font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:bg-white focus:outline-none"
            />
            <input
              type="number"
              step="1"
              value={newV}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setNewV(e.target.value);
                if (zoneValidationError !== null) {
                  setZoneValidationError(null);
                }
              }}
              placeholder="v"
              aria-label="Индекс пояса v"
              className="w-13 rounded-md border border-slate-200 bg-slate-50/70 px-2 py-1 text-center font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:bg-white focus:outline-none"
            />
            <input
              type="number"
              step="1"
              value={newW}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                setNewW(e.target.value);
                if (zoneValidationError !== null) {
                  setZoneValidationError(null);
                }
              }}
              placeholder="w"
              aria-label="Индекс пояса w"
              className="w-13 rounded-md border border-slate-200 bg-slate-50/70 px-2 py-1 text-center font-mono text-xs text-slate-900 tabular-nums focus:border-blue-500 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-blue-600" />
              Добавить пояс
            </button>
          </form>
        </div>

        {zoneValidationError !== null && (
          <div
            role="alert"
            className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs text-red-800"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
            <span>{zoneValidationError}</span>
          </div>
        )}

        {zones.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {zones.map((zone) => {
              const zoneLabel = formatZoneChipLabel(zone.uvw);
              return (
                <div
                  key={zone.id}
                  className={
                    zone.visible
                      ? 'inline-flex items-center rounded-lg border border-blue-200 bg-blue-50/80 text-xs text-blue-900'
                      : 'inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-500 opacity-75'
                  }
                >
                  <button
                    type="button"
                    aria-pressed={zone.visible}
                    onClick={() => {
                      onToggleZone(zone.id);
                    }}
                    title={
                      zone.visible
                        ? `Скрыть дугу пояса ${zoneLabel}`
                        : `Показать дугу пояса ${zoneLabel}`
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 font-mono font-medium cursor-pointer"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-slate-900/15"
                      style={{ backgroundColor: zone.color }}
                    />
                    <span>{zoneLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveZone(zone.id);
                    }}
                    aria-label={`Удалить пояс ${zoneLabel}`}
                    title={`Удалить пояс ${zoneLabel}`}
                    className="mr-1 rounded p-0.5 text-slate-400 transition-colors hover:bg-red-100 hover:text-red-600 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}