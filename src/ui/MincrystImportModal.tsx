import { useEffect, useMemo, useState } from 'react';
import type * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CrystalSystem,
  LatticeData,
  PointGroupData,
  SimpleFormInput,
} from '../core/index';
import { MillerLabel, buildStructuredMillerLabel } from '../viewer/index';
import type { NegativeIndexStyle } from '../viewer/index';
import { candidatesToSimpleForms, parseMincrystTable } from './mincrystParser';
import type {
  BfdhDistanceMode,
  ParsedSimpleFormCandidate,
  TableColumnLayout,
} from './mincrystParser';

/** Входные свойства модального окна импорта таблиц JCPDS / MINCRYST `MincrystImportModal`. */
export interface MincrystImportModalProps {
  /** Флаг видимости модального окна. */
  readonly isOpen: boolean;
  /** Предвычисленные метрические данные элементарной ячейки (для расчёта `d_hkl` и БФДХ). */
  readonly lattice: LatticeData;
  /** Активная точечная группа (для симметрийной дедупликации орбит и расчёта кратности). */
  readonly pointGroup: PointGroupData;
  /** Использовать ли четырёхиндексные подписи Бравэ — Миллера `{hkil}` для `trigonal` / `hexagonal`. */
  readonly useBravaisMillerLabels: boolean;
  /** Стиль отображения отрицательных индексов Миллера (`'overline'` или `'minus'`, по умолчанию `'overline'`). */
  readonly negativeIndexStyle?: NegativeIndexStyle;
  /** Обработчик закрытия модального окна. */
  readonly onClose: () => void;
  /** Обработчик применения выбранных импортированных простых форм (`'replace'` или `'append'`). */
  readonly onApplyForms: (
    importedForms: readonly SimpleFormInput[],
    mode: 'replace' | 'append',
  ) => void;
}

/** Число главных простых форм, автоматически отмечаемых чекбоксами по умолчанию. */
const DEFAULT_CHECKED_FORMS_COUNT = 6;
/** Стабильная пустая карта переопределений чекбоксов при смене симметрии. */
const EMPTY_SELECTION_OVERRIDES: Readonly<Record<string, boolean>> = {};

/** Подписи форматов колонок для селектора опций парсера. */
const LAYOUT_OPTIONS: readonly {
  readonly value: TableColumnLayout;
  readonly label: string;
}[] = [
  { value: 'auto', label: 'Автоопределение' },
  { value: 'mincryst-multiline', label: 'MINCRYST (3 строки на рефлекс)' },
  { value: 'hkl-d-i', label: 'h k l · d · I (MINCRYST)' },
  { value: 'd-i-hkl', label: 'd · I · h k l (JCPDS)' },
  { value: '2theta-d-i-hkl', label: '2θ · d · I · h k l' },
  { value: 'hkl-only', label: 'Только индексы (h k l)' },
];

/** Подписи режимов расчёта стартовых расстояний `D`. */
const DISTANCE_MODE_OPTIONS: readonly {
  readonly value: BfdhDistanceMode;
  readonly label: string;
}[] = [
  { value: 'table-d-direct', label: 'Перенос d из таблицы (по умолчанию)' },
  { value: 'bfdh-reflection', label: 'Авторасчёт БФДХ (d_max / d_hkl)' },
  {
    value: 'bravais-primitive',
    label: 'Авторасчёт Бравэ (по примитивным {hkl})',
  },
];

/** Человекочитаемые названия распознанного формата таблицы. */
const DETECTED_LAYOUT_LABELS: Readonly<
  Record<Exclude<TableColumnLayout, 'auto'>, string>
> = {
  'mincryst-multiline': 'MINCRYST (многострочный буфер)',
  'hkl-d-i': 'h k l · d · I (MINCRYST)',
  'd-i-hkl': 'd · I · h k l (JCPDS)',
  '2theta-d-i-hkl': '2θ · d · I · h k l',
  'hkl-only': 'только h k l',
};

/** Реалистичные примеры таблиц рефлексов JCPDS / MINCRYST для каждой из 7 сингоний. */
const SAMPLE_TABLES_BY_SYSTEM: Readonly<Record<CrystalSystem, string>> = {
  cubic: [
    'h  k  l   d(A)    I',
    '1  1  1   3.256   12',
    '2  0  0   2.820   100',
    '2  2  0   1.994   55',
    '3  1  1   1.701   2',
    '2  2  2   1.628   15',
    '4  0  0   1.410   6',
  ].join('\n'),
  trigonal: [
    '1\t5\t0\t-1\t',
    '2.58124',
    '100.00',
    '2\t2\t1\t-2\t',
    '2.97491',
    '84.00',
    '3\t2\t2\t0\t',
    '3.98775',
    '70.70',
    '4\t2\t1\t1\t',
    '4.23485',
    '63.10',
  ].join('\n'),
  hexagonal: [
    'h  k  l   d(A)    I',
    '1  0  0   7.980   90',
    '0  0  2   4.595   50',
    '1  1  0   4.605   35',
    '1  0  2   3.985   45',
    '2  0  0   3.990   20',
    '1  1  2   3.254   95',
    '2  0  2   3.015   35',
    '2  1  1   2.867   100',
  ].join('\n'),
  tetragonal: [
    'h  k  l   d(A)    I',
    '1  1  0   3.247   100',
    '1  0  1   2.487   50',
    '2  0  0   2.297   8',
    '1  1  1   2.188   25',
    '2  1  0   2.054   10',
    '2  1  1   1.687   60',
    '2  2  0   1.624   20',
    '0  0  2   1.479   10',
  ].join('\n'),
  orthorhombic: [
    'h  k  l   d(A)    I',
    '2  0  0   8.542   100',
    '1  1  0   8.459   95',
    '0  2  0   4.869   35',
    '0  0  2   4.668   30',
    '1  1  2   4.090   65',
    '2  2  0   4.229   25',
    '3  1  2   3.379   75',
    '2  0  2   4.101   40',
  ].join('\n'),
  monoclinic: [
    'h  k  l   d(A)    I',
    '0  2  0   7.601   100',
    '1  2 -1   4.283   90',
    '0  4  0   3.800   18',
    '1  1  0   4.728   15',
    '-1 1  1   4.274   45',
    '0  0  2   2.868   35',
    '2  0  0   2.498   20',
    '-2 2  2   2.137   12',
  ].join('\n'),
  triclinic: [
    'h  k  l   d(A)    I',
    '0  0  1   6.390   25',
    '0  1  0   12.76   15',
    '1  0  0   7.270   20',
    '1  1  0   6.320   30',
    '1 -1  0   6.450   35',
    '-2 0  1   4.030   80',
    '0  0  2   3.196   100',
    '1  1 -1   3.780   45',
  ].join('\n'),
};

/** Форматирует табличное `d` / прямое `D` до 5 знаков после запятой без лишних хвостовых нулей. */
function formatCleanD(value: number): string {
  if (!Number.isFinite(value)) {
    return '—';
  }
  const normalized = Math.abs(value) < 1e-12 ? 0 : value;
  const fixed = normalized.toFixed(5);
  const trimmed = fixed
    .replace(/\.0+$/, '')
    .replace(/(\.\d*?[1-9])0+$/, '$1');
  return trimmed === '-0' || trimmed === '' ? '0' : trimmed;
}

/** Форматирует табличную интенсивность без лишних нулей после запятой. */
function formatIntensity(intensity: number | null): string {
  if (intensity === null) {
    return '—';
  }
  return Number.isInteger(intensity)
    ? String(intensity)
    : intensity.toFixed(1);
}

/**
 * Модальное окно вставки, разбора и живого предпросмотра дифракционных таблиц
 * JCPDS / MINCRYST с прямым переносом `d` из таблицы по умолчанию и дополнительными режимами БФДХ.
 */
export function MincrystImportModal({
  isOpen,
  lattice,
  pointGroup,
  useBravaisMillerLabels,
  negativeIndexStyle = 'overline',
  onClose,
  onApplyForms,
}: MincrystImportModalProps): React.JSX.Element | null {
  const selectionScopeKey = `${pointGroup.symbol}:${pointGroup.setting}`;
  const [rawText, setRawText] = useState<string>('');
  const [layout, setLayout] = useState<TableColumnLayout>('auto');
  const [distanceMode, setDistanceMode] =
    useState<BfdhDistanceMode>('table-d-direct');
  const [selectionState, setSelectionState] = useState<{
    readonly scopeKey: string;
    readonly overrides: Readonly<Record<string, boolean>>;
  }>({
    scopeKey: selectionScopeKey,
    overrides: EMPTY_SELECTION_OVERRIDES,
  });
  const [clipboardError, setClipboardError] = useState<string | null>(null);

  const selectionOverrides =
    selectionState.scopeKey === selectionScopeKey
      ? selectionState.overrides
      : EMPTY_SELECTION_OVERRIDES;

  // Закрытие модального окна по клавише Escape
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const parseResult = useMemo(() => {
    if (rawText.trim().length === 0) {
      return null;
    }
    return parseMincrystTable(rawText, lattice, pointGroup, {
      layout,
      distanceMode,
    });
  }, [rawText, lattice, pointGroup, layout, distanceMode]);

  const isCandidateChecked = (
    candidate: ParsedSimpleFormCandidate,
    index: number,
  ): boolean => {
    const override = selectionOverrides[candidate.orbitKey];
    if (override !== undefined) {
      return override;
    }
    return index < DEFAULT_CHECKED_FORMS_COUNT;
  };

  const selectedCandidates = useMemo((): readonly ParsedSimpleFormCandidate[] => {
    if (parseResult === null) {
      return [];
    }
    return parseResult.forms.filter((cand, idx) => {
      const override = selectionOverrides[cand.orbitKey];
      return override !== undefined
        ? override
        : idx < DEFAULT_CHECKED_FORMS_COUNT;
    });
  }, [parseResult, selectionOverrides]);

  if (!isOpen) {
    return null;
  }

  const resetSelectionOverrides = (): void => {
    setSelectionState({
      scopeKey: selectionScopeKey,
      overrides: EMPTY_SELECTION_OVERRIDES,
    });
  };

  const handleTextChange = (nextText: string): void => {
    setRawText(nextText);
    resetSelectionOverrides();
    setClipboardError(null);
  };

  const handlePasteClipboard = async (): Promise<void> => {
    setClipboardError(null);
    if (
      typeof navigator === 'undefined' ||
      navigator.clipboard === undefined ||
      typeof navigator.clipboard.readText !== 'function'
    ) {
      setClipboardError(
        'Браузер не предоставляет доступ к буферу обмена. Вставьте таблицу вручную (Ctrl+V / ⌘V).',
      );
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim().length === 0) {
        setClipboardError('Буфер обмена пуст.');
        return;
      }
      setRawText(text);
      resetSelectionOverrides();
    } catch {
      setClipboardError(
        'Доступ к буферу обмена отклонён. Вставьте текст таблицы вручную через Ctrl+V / ⌘V.',
      );
    }
  };

  const handleInsertSample = (): void => {
    setRawText(SAMPLE_TABLES_BY_SYSTEM[pointGroup.system]);
    setLayout('auto');
    resetSelectionOverrides();
    setClipboardError(null);
  };

  const handleToggleCandidate = (orbitKey: string, current: boolean): void => {
    setSelectionState((prev) => ({
      scopeKey: selectionScopeKey,
      overrides: {
        ...(prev.scopeKey === selectionScopeKey
          ? prev.overrides
          : EMPTY_SELECTION_OVERRIDES),
        [orbitKey]: !current,
      },
    }));
  };

  const handleSelectBatch = (mode: 'all' | 'top6' | 'none'): void => {
    if (parseResult === null) {
      return;
    }
    const nextOverrides: Record<string, boolean> = {};
    parseResult.forms.forEach((cand, idx) => {
      if (mode === 'all') {
        nextOverrides[cand.orbitKey] = true;
      } else if (mode === 'none') {
        nextOverrides[cand.orbitKey] = false;
      } else {
        nextOverrides[cand.orbitKey] = idx < DEFAULT_CHECKED_FORMS_COUNT;
      }
    });
    setSelectionState({
      scopeKey: selectionScopeKey,
      overrides: nextOverrides,
    });
  };

  const handleApply = (mode: 'replace' | 'append'): void => {
    if (selectedCandidates.length === 0) {
      return;
    }
    const importedForms = candidatesToSimpleForms(
      selectedCandidates,
      selectedCandidates.length,
    );
    onApplyForms(importedForms, mode);
    onClose();
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mincryst-import-title"
      onClick={handleBackdropClick}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Шапка модального окна */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5">
          <div>
            <h2
              id="mincryst-import-title"
              className="text-base font-bold text-slate-900"
            >
              Импорт таблицы рефлексов JCPDS / MINCRYST
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Сокращение кратных рефлексов и группировка по классу{' '}
              <span className="font-mono font-semibold text-slate-700">
                {pointGroup.symbol}
              </span>
              : по умолчанию центральные расстояния D переносятся напрямую из
              колонки d таблицы MINCRYST (авторасчёт по БФДХ доступен как
              дополнительный режим)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно импорта"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Основная прокручиваемая область */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Панель быстрых действий и опций парсера */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void handlePasteClipboard();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-100 cursor-pointer"
              >
                <ClipboardPaste className="h-3.5 w-3.5 text-blue-600" />
                Вставить из буфера
              </button>
              <button
                type="button"
                onClick={handleInsertSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                Пример таблицы
              </button>
              {rawText.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    handleTextChange('');
                  }}
                  className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 cursor-pointer"
                >
                  Очистить
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span>Колонки:</span>
                <select
                  value={layout}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                    setLayout(e.target.value as TableColumnLayout);
                    resetSelectionOverrides();
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                >
                  {LAYOUT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span>Расчёт D:</span>
                <select
                  value={distanceMode}
                  onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                    setDistanceMode(e.target.value as BfdhDistanceMode);
                    resetSelectionOverrides();
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                >
                  {DISTANCE_MODE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {clipboardError !== null && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{clipboardError}</span>
            </div>
          )}

          {/* Многострочное поле ввода таблицы */}
          <textarea
            rows={6}
            value={rawText}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
              handleTextChange(e.target.value);
            }}
            placeholder={
              'Вставьте таблицу рефлексов из MINCRYST, JCPDS, Excel или PDF (многострочный буфер, пробелы, табуляция, «;», десятичная точка или запятая)…\nНапример (MINCRYST):\n1\t5\t0\t-1\n2.58124\n100.00'
            }
            aria-label="Текст таблицы рефлексов JCPDS или MINCRYST"
            className="w-full resize-y rounded-xl border border-slate-200 bg-slate-50/70 p-3 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
          />

          {/* Живой предпросмотр результата разбора */}
          {parseResult !== null ? (
            <div className="space-y-3">
              {/* Сводка распознанного формата и статистика */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Формат:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {DETECTED_LAYOUT_LABELS[parseResult.detectedLayout]}
                    </span>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-slate-600 tabular-nums">
                    Строк распознано:{' '}
                    <strong className="text-slate-900">
                      {parseResult.rows.length}
                    </strong>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-slate-600 tabular-nums">
                    Уникальных форм:{' '}
                    <strong className="text-slate-900">
                      {parseResult.forms.length}
                    </strong>
                  </span>
                </div>

                {parseResult.forms.length > 0 && (
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectBatch('top6');
                      }}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Первые{' '}
                      {Math.min(
                        DEFAULT_CHECKED_FORMS_COUNT,
                        parseResult.forms.length,
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectBatch('all');
                      }}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      Все
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleSelectBatch('none');
                      }}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      Снять
                    </button>
                  </div>
                )}
              </div>

              {/* Предупреждения парсера (отсутствие d, сокращение кратных, слияние эквивалентных, пропуски) */}
              {parseResult.warnings.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-950">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <ul className="space-y-0.5">
                    {parseResult.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Сворачиваемый список пропущенных строк */}
              {parseResult.skippedLines.length > 0 && (
                <details className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs text-slate-700">
                  <summary className="cursor-pointer font-medium text-slate-800 select-none">
                    Показать пропущенные строки (
                    {parseResult.skippedLines.length})
                  </summary>
                  <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto border-t border-slate-200 pt-2 font-mono text-[11px]">
                    {parseResult.skippedLines.map((item) => (
                      <li
                        key={`${item.lineNumber}-${item.text}`}
                        className="flex flex-wrap items-baseline gap-2"
                      >
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-slate-700">
                          стр. {item.lineNumber}
                        </span>
                        <span className="truncate text-slate-900">
                          {item.text}
                        </span>
                        <span className="font-sans text-slate-500">
                          — {item.reason}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {/* Таблица найденных уникальных простых форм */}
              {parseResult.forms.length > 0 ? (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="w-9 px-3 py-2 text-center">Выбр.</th>
                        <th className="px-3 py-2">Простая форма</th>
                        <th className="px-3 py-2">Исх. рефлекс</th>
                        <th className="px-3 py-2 text-right">Кратн.</th>
                        <th className="px-3 py-2 text-right">d табл. (Å)</th>
                        <th className="px-3 py-2 text-right">d расч. (Å)</th>
                        <th className="px-3 py-2 text-right">I_max</th>
                        <th className="px-3 py-2 text-right">
                          {distanceMode === 'table-d-direct'
                            ? 'Итоговое D'
                            : 'Старт D (БФДХ)'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {parseResult.forms.map((cand, idx) => {
                        const checked = isCandidateChecked(cand, idx);
                        const formPlainText = buildStructuredMillerLabel(
                          cand.primitiveHkl,
                          pointGroup.system,
                          useBravaisMillerLabels,
                          'form',
                          negativeIndexStyle,
                        ).plainText;
                        return (
                          <tr
                            key={cand.orbitKey}
                            className={
                              checked
                                ? 'bg-blue-50/35 hover:bg-blue-50/60'
                                : 'opacity-65 hover:bg-slate-50'
                            }
                          >
                            <td className="px-3 py-2 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                aria-label={`Выбрать простую форму ${formPlainText}`}
                                onChange={() => {
                                  handleToggleCandidate(cand.orbitKey, checked);
                                }}
                                className="h-3.5 w-3.5 accent-blue-600 cursor-pointer"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className="h-3 w-3 shrink-0 rounded-full ring-1 ring-slate-900/15"
                                  style={{ backgroundColor: cand.color }}
                                />
                                <MillerLabel
                                  hkl={cand.primitiveHkl}
                                  system={pointGroup.system}
                                  useBravaisMiller={useBravaisMillerLabels}
                                  brackets="form"
                                  negativeStyle={negativeIndexStyle}
                                  className="font-mono font-semibold text-slate-900"
                                />
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <MillerLabel
                                  hkl={cand.representativeRawHkl}
                                  system={pointGroup.system}
                                  useBravaisMiller={useBravaisMillerLabels}
                                  brackets="pole"
                                  negativeStyle={negativeIndexStyle}
                                  className="font-mono text-slate-700"
                                />
                                {cand.wasReduced && (
                                  <span className="rounded bg-blue-50 px-1 py-0.5 text-[10px] font-medium text-blue-700">
                                    сокр.
                                  </span>
                                )}
                                {cand.mergedReflectionsCount > 1 && (
                                  <span className="rounded bg-slate-100 px-1 py-0.5 text-[10px] font-medium text-slate-600 tabular-nums">
                                    ×{cand.mergedReflectionsCount}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-slate-700 tabular-nums">
                              {cand.multiplicity}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-slate-800 tabular-nums">
                              {cand.dObserved !== null
                                ? formatCleanD(cand.dObserved)
                                : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-slate-600 tabular-nums">
                              {cand.dCalculated.toFixed(4)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-slate-600 tabular-nums">
                              {formatIntensity(cand.maxIntensity)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                              {distanceMode === 'table-d-direct'
                                ? formatCleanD(cand.suggestedDistance)
                                : cand.suggestedDistance.toFixed(2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-xs text-slate-500">
                  В вставленном тексте не найдено ни одной валидной строки
                  рефлексов. Попробуйте сменить формат колонок вручную.
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center text-xs text-slate-500">
              Вставьте скопированную таблицу рефлексов из MINCRYST / JCPDS или
              нажмите «Пример таблицы» для предпросмотра.
            </div>
          )}
        </div>

        {/* Нижняя панель кнопок применения */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/80 px-5 py-3">
          <span className="text-xs text-slate-600 tabular-nums">
            Выбрано форм:{' '}
            <strong className="text-slate-900">
              {selectedCandidates.length}
            </strong>
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={selectedCandidates.length === 0}
              onClick={() => {
                handleApply('append');
              }}
              className="rounded-lg border border-blue-600 bg-white px-3.5 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-50 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 cursor-pointer"
            >
              Добавить к текущим
            </button>
            <button
              type="button"
              disabled={selectedCandidates.length === 0}
              onClick={() => {
                handleApply('replace');
              }}
              className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer"
            >
              Заменить формы
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}