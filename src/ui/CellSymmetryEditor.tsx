import { useMemo, useState } from 'react';
import type * as React from 'react';
import { AlertTriangle, Lock, Search, Sparkles, Unlock } from 'lucide-react';
import {
  SPACE_GROUP_LIST,
  getAvailableSettings,
  getDefaultSetting,
  getPointGroup,
  resolveSymmetry,
} from '../core/index';
import type {
  PointGroupSymbol,
  ResolvedSymmetry,
  SpaceGroupEntry,
  SymmetrySetting,
  UnitCellParams,
} from '../core/index';
import {
  CRYSTAL_SYSTEM_LABELS_RU,
  POINT_GROUPS_BY_SYSTEM,
  enforceCellConstraints,
  getLockedCellParamInfo,
  updateUnitCellParam,
} from './cellHelpers';
import type { UnitCellParamKey } from './cellHelpers';

/** Входные свойства редактора симметрии и параметров элементарной ячейки `CellSymmetryEditor`. */
export interface CellSymmetryEditorProps {
  /** Текущие параметры элементарной ячейки (длины в Å, углы в градусах). */
  readonly cell: UnitCellParams;
  /** Текущий входной символ или номер группы симметрии. */
  readonly symmetry: string | number;
  /** Текущая явная установка симметрии (если задана). */
  readonly setting: SymmetrySetting | undefined;
  /** Результат распознавания активной симметрии математическим ядром. */
  readonly resolvedSymmetry: ResolvedSymmetry;
  /** Предупреждения ядра о несоответствии параметров ячейки ограничениям сингонии. */
  readonly cellWarnings: readonly string[];
  /** Флаг автофиксации симметрийных ограничений параметров ячейки. */
  readonly lockConstraints: boolean;
  /** Обработчик изменения параметров элементарной ячейки. */
  readonly onChangeCell: (nextCell: UnitCellParams) => void;
  /** Обработчик изменения группы симметрии, установки и (при автофиксации) ячейки. */
  readonly onChangeSymmetry: (
    nextSymmetry: string | number,
    nextSetting: SymmetrySetting | undefined,
    nextCell: UnitCellParams,
  ) => void;
  /** Обработчик переключения режима автофиксации ограничений ячейки. */
  readonly onToggleLockConstraints: (locked: boolean) => void;
}

/** Описание числового поля ввода одного из 6 параметров элементарной ячейки. */
interface CellFieldDescriptor {
  readonly key: UnitCellParamKey;
  readonly label: string;
  readonly unit: string;
  readonly min: string;
  readonly max?: string;
}

const LENGTH_FIELDS: readonly CellFieldDescriptor[] = [
  { key: 'a', label: 'a', unit: 'Å', min: '0.01' },
  { key: 'b', label: 'b', unit: 'Å', min: '0.01' },
  { key: 'c', label: 'c', unit: 'Å', min: '0.01' },
];

const ANGLE_FIELDS: readonly CellFieldDescriptor[] = [
  { key: 'alpha', label: 'α', unit: '°', min: '1', max: '179' },
  { key: 'beta', label: 'β', unit: '°', min: '1', max: '179' },
  { key: 'gamma', label: 'γ', unit: '°', min: '1', max: '179' },
];

/** Форматирует подпись пространственной группы для `<select>` (`#160 R3m (3m · 3m1)`). */
function formatSpaceGroupOptionLabel(sg: SpaceGroupEntry): string {
  const details =
    sg.setting !== 'standard'
      ? `${sg.pointGroup} · ${sg.setting}`
      : sg.pointGroup;
  return `#${sg.number} ${sg.symbol} (${details})`;
}

/** Нормализует строку поиска для компактного сравнения символов групп. */
function toCompactFilterText(value: string): string {
  return value.replace(/[−–—]/g, '-').replace(/[\s_]+/g, '').toLowerCase();
}

/**
 * Компактная карточка настройки кристаллографической симметрии (230 пространственных
 * и 32 точечные группы с установками) и 6 параметров элементарной ячейки с автофиксацией.
 */
export function CellSymmetryEditor({
  cell,
  symmetry,
  setting,
  resolvedSymmetry,
  cellWarnings,
  lockConstraints,
  onChangeCell,
  onChangeSymmetry,
  onToggleLockConstraints,
}: CellSymmetryEditorProps): React.JSX.Element {
  const symmetryKey = `${String(symmetry)}:${setting ?? ''}:${resolvedSymmetry.source}`;

  const [modeOverride, setModeOverride] = useState<{
    readonly key: string;
    readonly mode: 'space-group' | 'point-group';
  } | null>(null);
  const [sgQuery, setSgQuery] = useState<string>('');
  const [errorState, setErrorState] = useState<{
    readonly key: string;
    readonly message: string;
  } | null>(null);
  const [focusedField, setFocusedField] = useState<{
    readonly symmetryKey: string;
    readonly key: UnitCellParamKey;
    readonly draft: string;
  } | null>(null);

  const mode: 'space-group' | 'point-group' =
    modeOverride !== null && modeOverride.key === symmetryKey
      ? modeOverride.mode
      : resolvedSymmetry.source;

  const quickInputError: string | null =
    errorState !== null && errorState.key === symmetryKey
      ? errorState.message
      : null;

  const currentPg = resolvedSymmetry.pointGroup;
  const currentSystem = currentPg.system;
  const currentSetting = currentPg.setting;

  const availableSettings = useMemo(
    () => getAvailableSettings(currentPg.symbol),
    [currentPg.symbol],
  );

  const lockedParamInfo = useMemo(
    () => getLockedCellParamInfo(currentSystem, currentSetting),
    [currentSystem, currentSetting],
  );

  const filteredSpaceGroups = useMemo((): readonly SpaceGroupEntry[] => {
    const trimmed = sgQuery.trim();
    if (trimmed.length === 0) {
      return SPACE_GROUP_LIST;
    }

    const lowerQuery = trimmed.toLowerCase();
    const compactQuery = toCompactFilterText(trimmed);
    const strippedNumQuery = lowerQuery.replace(/^(?:#|№|sg)\s*/i, '');

    let exactResolvedSg: SpaceGroupEntry | undefined;
    try {
      const resolved = resolveSymmetry(trimmed);
      if (resolved.source === 'space-group') {
        exactResolvedSg = resolved.spaceGroup;
      }
    } catch {
      // Черновой ввод в поиске не должен прерывать фильтрацию списка
    }

    const matches = SPACE_GROUP_LIST.filter((sg) => {
      if (exactResolvedSg !== undefined && sg.number === exactResolvedSg.number) {
        return true;
      }
      if (
        strippedNumQuery.length > 0 &&
        String(sg.number).includes(strippedNumQuery)
      ) {
        return true;
      }
      if (toCompactFilterText(sg.symbol).includes(compactQuery)) {
        return true;
      }
      if (toCompactFilterText(sg.pointGroup).includes(compactQuery)) {
        return true;
      }
      if (sg.setting.toLowerCase().includes(lowerQuery)) {
        return true;
      }
      if (CRYSTAL_SYSTEM_LABELS_RU[sg.system].includes(lowerQuery)) {
        return true;
      }
      return false;
    });

    if (exactResolvedSg !== undefined) {
      const exactNumber = exactResolvedSg.number;
      return [
        exactResolvedSg,
        ...matches.filter((sg) => sg.number !== exactNumber),
      ];
    }

    return matches;
  }, [sgQuery]);

  const selectedSpaceGroupValue =
    resolvedSymmetry.spaceGroup !== undefined &&
    filteredSpaceGroups.some(
      (sg) => sg.number === resolvedSymmetry.spaceGroup?.number,
    )
      ? String(resolvedSymmetry.spaceGroup.number)
      : '';

  const handleApplyQuickInput = (): void => {
    const trimmed = sgQuery.trim();
    if (trimmed.length === 0) {
      setErrorState(null);
      return;
    }
    try {
      const resolved = resolveSymmetry(trimmed);
      const nextPg = resolved.pointGroup;
      const nextCell = lockConstraints
        ? enforceCellConstraints(cell, nextPg.system, nextPg.setting)
        : cell;
      setErrorState(null);
      setModeOverride(null);
      setFocusedField(null);
      setSgQuery('');
      if (resolved.source === 'space-group' && resolved.spaceGroup !== undefined) {
        onChangeSymmetry(
          resolved.spaceGroup.symbol,
          resolved.spaceGroup.setting,
          nextCell,
        );
      } else {
        onChangeSymmetry(nextPg.symbol, nextPg.setting, nextCell);
      }
    } catch (err: unknown) {
      setErrorState({
        key: symmetryKey,
        message:
          err instanceof Error
            ? err.message
            : 'Не удалось распознать обозначение группы симметрии.',
      });
    }
  };

  const handleSelectSpaceGroup = (
    e: React.ChangeEvent<HTMLSelectElement>,
  ): void => {
    const num = Number(e.target.value);
    const entry = SPACE_GROUP_LIST.find((sg) => sg.number === num);
    if (entry === undefined) {
      return;
    }
    const nextPg = getPointGroup(entry.pointGroup, entry.setting);
    const nextCell = lockConstraints
      ? enforceCellConstraints(cell, nextPg.system, nextPg.setting)
      : cell;
    setErrorState(null);
    setModeOverride(null);
    setFocusedField(null);
    onChangeSymmetry(entry.symbol, entry.setting, nextCell);
  };

  const handleSelectPointGroup = (
    e: React.ChangeEvent<HTMLSelectElement>,
  ): void => {
    const nextSymbol = e.target.value as PointGroupSymbol;
    const nextSetting = getDefaultSetting(nextSymbol);
    const nextPg = getPointGroup(nextSymbol, nextSetting);
    const nextCell = lockConstraints
      ? enforceCellConstraints(cell, nextPg.system, nextPg.setting)
      : cell;
    setErrorState(null);
    setModeOverride(null);
    setFocusedField(null);
    onChangeSymmetry(nextSymbol, nextSetting, nextCell);
  };

  const handleSelectSetting = (
    e: React.ChangeEvent<HTMLSelectElement>,
  ): void => {
    const nextSetting = e.target.value as SymmetrySetting;
    const nextPg = getPointGroup(currentPg.symbol, nextSetting);
    const nextCell = lockConstraints
      ? enforceCellConstraints(cell, nextPg.system, nextPg.setting)
      : cell;
    setErrorState(null);
    setModeOverride(null);
    setFocusedField(null);
    onChangeSymmetry(currentPg.symbol, nextSetting, nextCell);
  };

  const handleToggleLock = (): void => {
    const nextLocked = !lockConstraints;
    setFocusedField(null);
    onToggleLockConstraints(nextLocked);
    if (nextLocked) {
      onChangeCell(enforceCellConstraints(cell, currentSystem, currentSetting));
    }
  };

  const handleAlignCellToSystem = (): void => {
    setFocusedField(null);
    onChangeCell(enforceCellConstraints(cell, currentSystem, currentSetting));
  };

  const handleParamInputChange = (
    key: UnitCellParamKey,
    rawValue: string,
  ): void => {
    setFocusedField({ symmetryKey, key, draft: rawValue });
    if (rawValue.trim().length === 0) {
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed)) {
      return;
    }
    const nextCell = updateUnitCellParam(
      cell,
      key,
      parsed,
      currentSystem,
      currentSetting,
      lockConstraints,
    );
    if (nextCell !== cell) {
      onChangeCell(nextCell);
    }
  };

  const renderCellField = (field: CellFieldDescriptor): React.JSX.Element => {
    const lockBadge = lockedParamInfo[field.key];
    const isLocked = lockConstraints && lockBadge !== undefined;
    const isFieldFocused =
      focusedField !== null &&
      focusedField.symmetryKey === symmetryKey &&
      focusedField.key === field.key;
    const inputValue =
      !isLocked && isFieldFocused ? focusedField.draft : String(cell[field.key]);

    return (
      <label key={field.key} className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-semibold text-slate-700">
            {field.label}{' '}
            <span className="font-normal text-slate-400">({field.unit})</span>
          </span>
          {lockBadge !== undefined && (
            <span
              className={
                isLocked
                  ? 'rounded bg-blue-50 px-1 py-0.5 font-mono text-[10px] font-semibold text-blue-700'
                  : 'rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-500'
              }
            >
              {lockBadge}
            </span>
          )}
        </div>
        <input
          type="number"
          step="0.01"
          min={field.min}
          max={field.max}
          disabled={isLocked}
          value={inputValue}
          onFocus={() => {
            setFocusedField({
              symmetryKey,
              key: field.key,
              draft: String(cell[field.key]),
            });
          }}
          onBlur={() => {
            setFocusedField(null);
          }}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
            handleParamInputChange(field.key, e.target.value);
          }}
          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-xs text-slate-900 tabular-nums transition-colors focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
        />
      </label>
    );
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
      {/* Заголовок и переключатель режима симметрии */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Симметрия и элементарная ячейка
          </h3>
          <p className="text-[11px] text-slate-500">
            Сингония:{' '}
            <span className="font-medium text-slate-700">
              {CRYSTAL_SYSTEM_LABELS_RU[currentSystem]}
            </span>{' '}
            · класс{' '}
            <span className="font-mono font-semibold text-slate-700">
              {currentPg.symbol}
            </span>{' '}
            ({currentPg.schoenflies}, порядок {currentPg.order})
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Режим выбора группы симметрии"
          className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'space-group'}
            onClick={() => {
              setModeOverride({ key: symmetryKey, mode: 'space-group' });
              setErrorState(null);
            }}
            className={
              mode === 'space-group'
                ? 'rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 shadow-2xs cursor-pointer'
                : 'rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer'
            }
          >
            Пространственная (230)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'point-group'}
            onClick={() => {
              setModeOverride({ key: symmetryKey, mode: 'point-group' });
              setErrorState(null);
            }}
            className={
              mode === 'point-group'
                ? 'rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 shadow-2xs cursor-pointer'
                : 'rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer'
            }
          >
            Точечная (32)
          </button>
        </div>
      </div>

      {/* Секция выбора группы симметрии */}
      {mode === 'space-group' ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={sgQuery}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setSgQuery(e.target.value);
                  if (quickInputError !== null) {
                    setErrorState(null);
                  }
                }}
                onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyQuickInput();
                  }
                }}
                placeholder="Поиск или ввод: #160, R3m, P 21/c, 225, R-3c:H"
                aria-label="Поиск или прямой ввод пространственной группы"
                className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pr-2.5 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleApplyQuickInput}
              disabled={sgQuery.trim().length === 0}
              className="shrink-0 rounded-lg border border-blue-600 bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 cursor-pointer"
            >
              Применить
            </button>
          </div>

          {quickInputError !== null && (
            <div
              role="alert"
              className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-800"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
              <span>{quickInputError}</span>
            </div>
          )}

          <select
            value={selectedSpaceGroupValue}
            onChange={handleSelectSpaceGroup}
            aria-label="Список пространственных групп ITA"
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
          >
            {selectedSpaceGroupValue === '' && (
              <option value="" disabled>
                {filteredSpaceGroups.length === 0
                  ? 'Совпадений в таблице 230 групп не найдено'
                  : 'Выберите пространственную группу…'}
              </option>
            )}
            {filteredSpaceGroups.map((sg) => (
              <option key={sg.number} value={String(sg.number)}>
                {formatSpaceGroupOptionLabel(sg)}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[170px]">
            <label className="sr-only" htmlFor="point-group-select">
              Точечная группа симметрии
            </label>
            <select
              id="point-group-select"
              value={currentPg.symbol}
              onChange={handleSelectPointGroup}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            >
              {POINT_GROUPS_BY_SYSTEM.map((bucket) => (
                <optgroup key={bucket.system} label={bucket.label}>
                  {bucket.groups.map((symbol) => {
                    const info = getPointGroup(symbol);
                    return (
                      <option key={symbol} value={symbol}>
                        {symbol} ({info.schoenflies})
                      </option>
                    );
                  })}
                </optgroup>
              ))}
            </select>
          </div>

          {availableSettings.length > 1 && (
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="symmetry-setting-select"
                className="text-[11px] font-medium text-slate-500"
              >
                Установка:
              </label>
              <select
                id="symmetry-setting-select"
                value={currentSetting}
                onChange={handleSelectSetting}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                {availableSettings.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}

      {/* Заголовок блока параметров элементарной ячейки и кнопка автофиксации */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
        <span className="text-xs font-semibold text-slate-800">
          Параметры ячейки (a, b, c · α, β, γ)
        </span>
        <button
          type="button"
          onClick={handleToggleLock}
          aria-pressed={lockConstraints}
          title={
            lockConstraints
              ? 'Симметрийные ограничения ячейки зафиксированы (нажмите для ручного редактирования)'
              : 'Ограничения сняты (нажмите, чтобы выровнять и зафиксировать ячейку по сингонии)'
          }
          className={
            lockConstraints
              ? 'inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800 transition-colors hover:bg-blue-100 cursor-pointer'
              : 'inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer'
          }
        >
          {lockConstraints ? (
            <>
              <Lock className="h-3 w-3 text-blue-600" />
              Автофиксация вкл.
            </>
          ) : (
            <>
              <Unlock className="h-3 w-3 text-slate-500" />
              Свободный ввод
            </>
          )}
        </button>
      </div>

      {/* Сетки 3×2 числовых полей ячейки */}
      <div className="grid grid-cols-3 gap-2">
        {LENGTH_FIELDS.map(renderCellField)}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {ANGLE_FIELDS.map(renderCellField)}
      </div>

      {/* Предупреждение о несовместимости параметров ячейки с сингонией */}
      {cellWarnings.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50/90 p-2.5 text-[11px] text-amber-950"
        >
          <div className="flex items-start gap-1.5 flex-1 min-w-[180px]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            <ul className="space-y-0.5">
              {cellWarnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={handleAlignCellToSystem}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100 cursor-pointer"
          >
            <Sparkles className="h-3 w-3 text-amber-600" />
            Выровнять по сингонии
          </button>
        </div>
      )}
    </div>
  );
}