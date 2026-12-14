import { useMemo, useState } from 'react';
import type * as React from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { buildCrystal, computePlane } from './core/index';
import type {
  CrystalOutput,
  CrystalSystem,
  MillerIndices,
  PlaneGeometry,
  ResolvedSymmetry,
  SimpleFormInput,
  StereoHemisphere,
  StereoPole,
} from './core/index';
import {
  CrystalCanvas,
  DEFAULT_VIEWER_3D_SETTINGS,
  DEFAULT_VIEWER_STEREO_SETTINGS,
  StereoProjection,
  formatPoleLabel,
} from './viewer/index';
import type {
  CameraPresetView,
  Viewer3DSettings,
  ViewerHighlightState,
  ViewerStereoSettings,
  ZoneOverlayItem,
} from './viewer/index';
import { MINERAL_PRESETS } from './ui/presets';
import type { MineralPreset } from './ui/presets';

/** Локализованные названия кристаллографических сингоний для бейджей и подсказок. */
const SYSTEM_LABELS_RU: Readonly<Record<CrystalSystem, string>> = {
  triclinic: 'триклинная',
  monoclinic: 'моноклинная',
  orthorhombic: 'ромбическая',
  tetragonal: 'тетрагональная',
  trigonal: 'тригональная',
  hexagonal: 'гексагональная',
  cubic: 'кубическая',
};

/** Кнопки стандартных кристаллографических ракурсов 3D-камеры. */
const CAMERA_PRESET_BUTTONS: readonly {
  readonly view: CameraPresetView;
  readonly label: string;
}[] = [
  { view: 'isometric', label: 'Изометрия' },
  { view: 'top-z', label: '+Z (сверху)' },
  { view: 'front-x', label: '+X' },
  { view: 'side-y', label: '+Y' },
];

/** Результат безопасного вызова математического ядра `buildCrystal`. */
type CrystalBuildResult =
  | { readonly ok: true; readonly data: CrystalOutput }
  | { readonly ok: false; readonly error: string };

/** Сводные данные активного полюса / грани для карточки инспектора. */
interface InspectedPoleDetails {
  readonly pole: StereoPole;
  readonly planeGeom: PlaneGeometry;
  readonly poleLabel: string;
  readonly formLabel: string;
  readonly multiplicity: number;
  readonly visibleFacesInForm: number;
  readonly statusText: 'Видима на кристалле' | 'Поглощена';
}

/** Обнуляет индекс полюса, если он выходит за границы текущего массива `poles`. */
function sanitizePoleIndex(
  index: number | null,
  poleCount: number,
): number | null {
  if (
    index === null ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= poleCount
  ) {
    return null;
  }
  return index;
}

/** Форматирует символ простой формы `{hkl}` или `{hkil}` с надстрочной чертой для отрицательных индексов. */
function formatFormLabel(
  hkl: MillerIndices,
  system: CrystalSystem,
  useBravaisMiller: boolean,
): string {
  const poleLabel = formatPoleLabel(hkl, system, useBravaisMiller);
  return `{${poleLabel.slice(1, -1)}}`;
}

/** Форматирует подпись кристаллографического пояса `[uvw]`. */
function formatZoneLabel(uvw: MillerIndices): string {
  const sep = uvw.some((v) => Math.abs(v) >= 10 || v < 0) ? ' ' : '';
  return `[${uvw.join(sep)}]`;
}

/** Формирует сводную строку активной симметрии (пространственная + точечная группа, установка, сингония). */
function formatSymmetryBadge(symmetry: ResolvedSymmetry): string {
  const parts: string[] = [];
  if (symmetry.spaceGroup !== undefined) {
    parts.push(symmetry.spaceGroup.symbol);
  }
  parts.push(symmetry.pointGroup.symbol);
  if (symmetry.pointGroup.setting !== 'standard') {
    parts.push(symmetry.pointGroup.setting);
  }
  parts.push(
    `${SYSTEM_LABELS_RU[symmetry.pointGroup.system]} (${symmetry.pointGroup.system})`,
  );
  return parts.join(' · ');
}

/** Возвращает человекочитаемое описание полусферы полюса на стереограмме. */
function formatHemisphereLabel(
  hemisphere: StereoHemisphere,
  hasOppositePair: boolean,
): string {
  const pairNote = hasOppositePair ? ' · пара ⊙' : '';
  switch (hemisphere) {
    case 'upper':
      return `Верхняя • (z > 0)${pairNote}`;
    case 'lower':
      return `Нижняя ○ (z < 0)${pairNote}`;
    case 'equator':
      return 'Экватор (z = 0)';
  }
}

/** Возвращает классы компактной кнопки-переключателя на панелях инструментов 3D и 2D. */
function getToggleChipClass(isActive: boolean): string {
  return isActive
    ? 'inline-flex items-center gap-1.5 rounded-md border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 transition-colors hover:bg-blue-100 cursor-pointer'
    : 'inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer';
}

/** Главный интерактивный двухпанельный стенд MendeleevCrystal (`3D ↔ SVG`). */
export function App(): React.JSX.Element {
  const initialPreset = MINERAL_PRESETS[0];

  const [activePresetId, setActivePresetId] = useState<string>(
    initialPreset.id,
  );
  const [forms, setForms] = useState<readonly SimpleFormInput[]>(
    initialPreset.forms,
  );
  const [zones, setZones] = useState<readonly ZoneOverlayItem[]>(
    initialPreset.defaultZones ?? [],
  );
  const [viewer3DSettings, setViewer3DSettings] = useState<Viewer3DSettings>(
    DEFAULT_VIEWER_3D_SETTINGS,
  );
  const [stereoSettings, setStereoSettings] = useState<ViewerStereoSettings>(
    DEFAULT_VIEWER_STEREO_SETTINGS,
  );
  const [cameraPreset, setCameraPreset] = useState<{
    readonly view: CameraPresetView;
    readonly nonce: number;
  }>({
    view: 'isometric',
    nonce: 0,
  });
  const [hoveredPoleIndex, setHoveredPoleIndex] = useState<number | null>(null);
  const [selectedPoleIndex, setSelectedPoleIndex] = useState<number | null>(
    null,
  );

  const activePreset: MineralPreset = useMemo(
    () =>
      MINERAL_PRESETS.find((item) => item.id === activePresetId) ??
      MINERAL_PRESETS[0],
    [activePresetId],
  );

  const buildResult = useMemo((): CrystalBuildResult => {
    try {
      const data = buildCrystal({
        cell: activePreset.cell,
        symmetry: activePreset.symmetry,
        setting: activePreset.setting,
        forms,
      });
      return { ok: true, data };
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Неизвестная ошибка построения кристаллического многогранника.';
      return { ok: false, error: message };
    }
  }, [activePreset, forms]);

  const crystal: CrystalOutput | null = buildResult.ok
    ? buildResult.data
    : null;
  const poleCount = crystal !== null ? crystal.projection.poles.length : 0;

  const safeHighlight = useMemo(
    (): ViewerHighlightState => ({
      hoveredPoleIndex: sanitizePoleIndex(hoveredPoleIndex, poleCount),
      selectedPoleIndex: sanitizePoleIndex(selectedPoleIndex, poleCount),
    }),
    [hoveredPoleIndex, selectedPoleIndex, poleCount],
  );

  const inspectedPoleIndex =
    safeHighlight.hoveredPoleIndex ?? safeHighlight.selectedPoleIndex;

  const inspectedDetails = useMemo((): InspectedPoleDetails | null => {
    if (crystal === null || inspectedPoleIndex === null) {
      return null;
    }
    const pole = crystal.projection.poles[inspectedPoleIndex];
    if (pole === undefined) {
      return null;
    }
    const system = crystal.symmetry.pointGroup.system;
    const planeGeom = computePlane(crystal.lattice, pole.hkl);

    let multiplicity = 0;
    let visibleFacesInForm = 0;
    for (const candidate of crystal.projection.poles) {
      if (candidate.formId === pole.formId) {
        multiplicity += 1;
        if (candidate.isPresentOnMesh) {
          visibleFacesInForm += 1;
        }
      }
    }

    const parentForm = forms.find((f) => f.id === pole.formId);
    const seedHkl = parentForm !== undefined ? parentForm.hkl : pole.hkl;

    return {
      pole,
      planeGeom,
      poleLabel: formatPoleLabel(
        pole.hkl,
        system,
        stereoSettings.useBravaisMillerLabels,
      ),
      formLabel: formatFormLabel(
        seedHkl,
        system,
        stereoSettings.useBravaisMillerLabels,
      ),
      multiplicity,
      visibleFacesInForm,
      statusText: pole.isPresentOnMesh ? 'Видима на кристалле' : 'Поглощена',
    };
  }, [
    crystal,
    inspectedPoleIndex,
    forms,
    stereoSettings.useBravaisMillerLabels,
  ]);

  const degenerateFormIdSet = useMemo(
    () =>
      new Set<string>(
        crystal !== null ? crystal.diagnostics.degenerateFormIds : [],
      ),
    [crystal],
  );

  const handleSelectPreset = (nextPresetId: string): void => {
    const nextPreset =
      MINERAL_PRESETS.find((item) => item.id === nextPresetId) ??
      MINERAL_PRESETS[0];
    setActivePresetId(nextPreset.id);
    setForms(nextPreset.forms);
    setZones(nextPreset.defaultZones ?? []);
    setHoveredPoleIndex(null);
    setSelectedPoleIndex(null);
    setCameraPreset((prev) => ({
      view: 'isometric',
      nonce: prev.nonce + 1,
    }));
  };

  const handleResetForms = (): void => {
    setForms(activePreset.forms);
    setHoveredPoleIndex(null);
    setSelectedPoleIndex(null);
  };

  const handleToggleFormVisibility = (formId: string): void => {
    setForms((prev) =>
      prev.map((form) =>
        form.id === formId ? { ...form, visible: !form.visible } : form,
      ),
    );
    setHoveredPoleIndex(null);
    setSelectedPoleIndex(null);
  };

  const handleFormDistanceChange = (
    formId: string,
    rawValue: string,
  ): void => {
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    setForms((prev) =>
      prev.map((form) =>
        form.id === formId ? { ...form, distance: rounded } : form,
      ),
    );
  };

  const handleAutoCloseCrystal = (): void => {
    if (
      crystal === null ||
      crystal.diagnostics.isClosed ||
      crystal.diagnostics.suggestedClosingForms.length === 0
    ) {
      return;
    }
    const suggested = crystal.diagnostics.suggestedClosingForms;
    setForms((prevForms) => {
      const visibleDistances = prevForms
        .filter((form) => form.visible)
        .map((form) => form.distance);
      const targetDistance =
        visibleDistances.length > 0 ? Math.max(...visibleDistances) : 1.0;

      const usedIds = new Set<string>(prevForms.map((f) => f.id.trim()));
      const closingForms: SimpleFormInput[] = suggested.map((hkl) => {
        const baseId = `closing-${hkl[0]}_${hkl[1]}_${hkl[2]}`;
        let uniqueId = baseId;
        let suffix = 2;
        while (usedIds.has(uniqueId)) {
          uniqueId = `${baseId}-${suffix}`;
          suffix += 1;
        }
        usedIds.add(uniqueId);
        return {
          id: uniqueId,
          hkl,
          distance: targetDistance,
          color: '#10b981',
          visible: true,
        };
      });

      return [...prevForms, ...closingForms];
    });
  };

  const handleToggleZone = (zoneId: string): void => {
    setZones((prev) =>
      prev.map((zone) =>
        zone.id === zoneId ? { ...zone, visible: !zone.visible } : zone,
      ),
    );
  };

  const crystalSystem: CrystalSystem =
    crystal !== null ? crystal.symmetry.pointGroup.system : 'cubic';
  const supportsBravaisMiller =
    crystalSystem === 'trigonal' || crystalSystem === 'hexagonal';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* 1. Компактная верхняя шапка */}
      <header className="border-b border-slate-200 bg-white shadow-2xs">
        <div className="mx-auto max-w-[1600px] px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-2xs">
                  <Box className="h-4 w-4" />
                </span>
                <span className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                  MendeleevCrystal
                </span>
              </div>

              {crystal !== null && (
                <>
                  <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-2.5 py-1 font-mono text-xs font-medium text-slate-700">
                    {formatSymmetryBadge(crystal.symmetry)}
                  </span>

                  {crystal.diagnostics.isClosed ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Замкнут
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      Открытая форма
                    </span>
                  )}
                </>
              )}
            </div>

            {/* Селектор учебных пресетов минералов */}
            <nav
              aria-label="Учебные пресеты кристаллов"
              className="flex flex-wrap items-center gap-1.5"
            >
              {MINERAL_PRESETS.map((preset) => {
                const isSelected = preset.id === activePreset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      handleSelectPreset(preset.id);
                    }}
                    title={`${preset.formula} — ${preset.description}`}
                    className={
                      isSelected
                        ? 'rounded-lg border border-blue-600 bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white shadow-2xs transition-colors cursor-pointer'
                        : 'rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 cursor-pointer'
                    }
                  >
                    {preset.name}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Подстрока активного пресета: формула, параметры ячейки и описание */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-xs text-slate-600">
            <p className="truncate">
              <span className="font-semibold text-slate-800">
                {activePreset.formula}
              </span>
              <span className="mx-1.5 text-slate-300">·</span>
              <span>{activePreset.description}</span>
            </p>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              a={activePreset.cell.a} b={activePreset.cell.b} c=
              {activePreset.cell.c} Å · α={activePreset.cell.alpha}° β=
              {activePreset.cell.beta}° γ={activePreset.cell.gamma}°
            </span>
          </div>
        </div>
      </header>

      {/* Основной контент страницы */}
      <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-4 p-4 sm:px-6">
        {!buildResult.ok ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              <div>
                <p className="font-semibold">Ошибка расчёта кристалла</p>
                <p className="mt-0.5 text-xs text-red-800">
                  {buildResult.error}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetForms}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Сбросить формы
            </button>
          </div>
        ) : (
          crystal !== null && (
            <>
              {/* 2. Основная двухпанельная рабочая область: 3D ↔ Стереопроекция */}
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 flex-1">
                {/* Левая карточка — 3D-кристалл (CrystalCanvas) */}
                <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <Box className="h-4 w-4 text-blue-600" />
                      <h2 className="text-sm font-semibold text-slate-800">
                        3D-полиэдр Вульфа
                      </h2>
                    </div>

                    {/* Ракурсы камеры и режим Орто / Перспектива */}
                    <div className="flex flex-wrap items-center gap-1">
                      <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5">
                        {CAMERA_PRESET_BUTTONS.map((btn) => {
                          const isCurrent = cameraPreset.view === btn.view;
                          return (
                            <button
                              key={btn.view}
                              type="button"
                              onClick={() => {
                                setCameraPreset((prev) => ({
                                  view: btn.view,
                                  nonce: prev.nonce + 1,
                                }));
                              }}
                              className={
                                isCurrent
                                  ? 'rounded px-2 py-0.5 text-xs font-semibold bg-slate-800 text-white cursor-pointer'
                                  : 'rounded px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer'
                              }
                            >
                              {btn.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setViewer3DSettings((prev) => ({
                            ...prev,
                            cameraMode:
                              prev.cameraMode === 'orthographic'
                                ? 'perspective'
                                : 'orthographic',
                          }));
                        }}
                        title="Переключить ортографическую и перспективную проекцию камеры"
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        {viewer3DSettings.cameraMode === 'orthographic'
                          ? 'Камера: Орто'
                          : 'Камера: Перспектива'}
                      </button>
                    </div>
                  </div>

                  {/* Вторая строка инструментов 3D: слои и прозрачность */}
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-white px-3.5 py-2">
                    <button
                      type="button"
                      aria-pressed={viewer3DSettings.showAxes}
                      onClick={() => {
                        setViewer3DSettings((prev) => ({
                          ...prev,
                          showAxes: !prev.showAxes,
                        }));
                      }}
                      className={getToggleChipClass(viewer3DSettings.showAxes)}
                    >
                      Оси a,b,c
                    </button>

                    <button
                      type="button"
                      aria-pressed={viewer3DSettings.showEdges}
                      onClick={() => {
                        setViewer3DSettings((prev) => ({
                          ...prev,
                          showEdges: !prev.showEdges,
                        }));
                      }}
                      className={getToggleChipClass(viewer3DSettings.showEdges)}
                    >
                      Рёбра
                    </button>

                    <button
                      type="button"
                      aria-pressed={viewer3DSettings.showFaceNormals}
                      onClick={() => {
                        setViewer3DSettings((prev) => ({
                          ...prev,
                          showFaceNormals: !prev.showFaceNormals,
                        }));
                      }}
                      className={getToggleChipClass(
                        viewer3DSettings.showFaceNormals,
                      )}
                    >
                      Нормали
                    </button>

                    <button
                      type="button"
                      aria-pressed={viewer3DSettings.transparentFaces}
                      onClick={() => {
                        setViewer3DSettings((prev) => ({
                          ...prev,
                          transparentFaces: !prev.transparentFaces,
                        }));
                      }}
                      className={getToggleChipClass(
                        viewer3DSettings.transparentFaces,
                      )}
                    >
                      Прозрачность
                    </button>

                    {viewer3DSettings.transparentFaces && (
                      <label className="ml-1 inline-flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs text-slate-700">
                        <span className="text-[11px] text-slate-500">α</span>
                        <input
                          type="range"
                          min="0.15"
                          max="1"
                          step="0.01"
                          value={viewer3DSettings.faceOpacity}
                          onChange={(
                            e: React.ChangeEvent<HTMLInputElement>,
                          ) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              setViewer3DSettings((prev) => ({
                                ...prev,
                                faceOpacity: val,
                              }));
                            }
                          }}
                          className="h-1.5 w-20 accent-blue-600 cursor-pointer"
                        />
                        <span className="w-8 font-mono text-[11px] tabular-nums">
                          {Math.round(viewer3DSettings.faceOpacity * 100)}%
                        </span>
                      </label>
                    )}
                  </div>

                  {/* 3D WebGL-холст */}
                  <div className="h-[420px] lg:h-[520px] w-full bg-slate-50">
                    <CrystalCanvas
                      mesh={crystal.mesh}
                      poles={crystal.projection.poles}
                      lattice={crystal.lattice}
                      settings={viewer3DSettings}
                      highlight={safeHighlight}
                      cameraPreset={cameraPreset}
                      onHoverPole={setHoveredPoleIndex}
                      onSelectPole={setSelectedPoleIndex}
                    />
                  </div>

                  {/* Нижняя строка метрики меша */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-3.5 py-2 text-xs text-slate-600">
                    <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                      <span>
                        Вершины V:{' '}
                        <strong className="text-slate-900">
                          {crystal.mesh.vertices.length}
                        </strong>
                      </span>
                      <span>
                        Рёбра E:{' '}
                        <strong className="text-slate-900">
                          {crystal.mesh.edges.length}
                        </strong>
                      </span>
                      <span>
                        Грани F:{' '}
                        <strong className="text-slate-900">
                          {crystal.mesh.faces.length}
                        </strong>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                      <span>
                        Объём V:{' '}
                        <strong className="text-slate-900">
                          {crystal.mesh.volume !== null
                            ? crystal.mesh.volume.toFixed(3)
                            : '—'}
                        </strong>
                      </span>
                      <span>
                        Площадь S:{' '}
                        <strong className="text-slate-900">
                          {crystal.mesh.surfaceArea !== null
                            ? crystal.mesh.surfaceArea.toFixed(3)
                            : '—'}
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Правая карточка — Гномостереографическая проекция (StereoProjection) */}
                <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
                    <div className="flex items-center gap-2">
                      <Compass className="h-4 w-4 text-blue-600" />
                      <h2 className="text-sm font-semibold text-slate-800">
                        Гномостереографическая проекция
                      </h2>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">
                      +Z в центре · +Y вправо · +X вниз
                    </span>
                  </div>

                  {/* Панель слоёв стереограммы */}
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 bg-white px-3.5 py-2">
                    <button
                      type="button"
                      aria-pressed={stereoSettings.showWulffNet}
                      onClick={() => {
                        setStereoSettings((prev) => ({
                          ...prev,
                          showWulffNet: !prev.showWulffNet,
                        }));
                      }}
                      className={getToggleChipClass(
                        stereoSettings.showWulffNet,
                      )}
                    >
                      Сетка Вульфа
                    </button>

                    <button
                      type="button"
                      aria-pressed={stereoSettings.showSymmetryElements}
                      onClick={() => {
                        setStereoSettings((prev) => ({
                          ...prev,
                          showSymmetryElements: !prev.showSymmetryElements,
                        }));
                      }}
                      className={getToggleChipClass(
                        stereoSettings.showSymmetryElements,
                      )}
                    >
                      Симметрия (m, Lₙ)
                    </button>

                    <button
                      type="button"
                      aria-pressed={stereoSettings.showPoleLabels}
                      onClick={() => {
                        setStereoSettings((prev) => ({
                          ...prev,
                          showPoleLabels: !prev.showPoleLabels,
                        }));
                      }}
                      className={getToggleChipClass(
                        stereoSettings.showPoleLabels,
                      )}
                    >
                      Подписи (hkl)
                    </button>

                    <button
                      type="button"
                      aria-pressed={stereoSettings.showAbsorbedPoles}
                      onClick={() => {
                        setStereoSettings((prev) => ({
                          ...prev,
                          showAbsorbedPoles: !prev.showAbsorbedPoles,
                        }));
                      }}
                      className={getToggleChipClass(
                        stereoSettings.showAbsorbedPoles,
                      )}
                    >
                      Поглощённые
                    </button>

                    {supportsBravaisMiller && (
                      <button
                        type="button"
                        aria-pressed={stereoSettings.useBravaisMillerLabels}
                        onClick={() => {
                          setStereoSettings((prev) => ({
                            ...prev,
                            useBravaisMillerLabels:
                              !prev.useBravaisMillerLabels,
                          }));
                        }}
                        className={getToggleChipClass(
                          stereoSettings.useBravaisMillerLabels,
                        )}
                      >
                        4-индекс (hkil)
                      </button>
                    )}

                    {zones.map((zone) => (
                      <button
                        key={zone.id}
                        type="button"
                        aria-pressed={zone.visible}
                        onClick={() => {
                          handleToggleZone(zone.id);
                        }}
                        className={getToggleChipClass(zone.visible)}
                      >
                        Пояс {formatZoneLabel(zone.uvw)}
                      </button>
                    ))}
                  </div>

                  {/* Квадратный контейнер SVG-стереограммы */}
                  <div className="h-[420px] lg:h-[520px] flex items-center justify-center bg-white p-2">
                    <div className="aspect-square h-full max-h-full max-w-full">
                      <StereoProjection
                        projection={crystal.projection}
                        lattice={crystal.lattice}
                        crystalSystem={crystalSystem}
                        settings={stereoSettings}
                        highlight={safeHighlight}
                        highlightEquivalentForm={
                          viewer3DSettings.highlightEquivalentForm
                        }
                        zones={zones}
                        onHoverPole={setHoveredPoleIndex}
                        onSelectPole={setSelectedPoleIndex}
                      />
                    </div>
                  </div>

                  {/* Легенда символов полусфер */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-3.5 py-2 text-xs text-slate-600">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 rounded-full bg-blue-600" />
                        <span>• верхняя</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-blue-600 bg-white" />
                        <span>○ нижняя</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-flex h-3 w-3 items-center justify-center rounded-full border-2 border-blue-600 bg-white">
                          <span className="h-1 w-1 rounded-full bg-blue-600" />
                        </span>
                        <span>⊙ обе</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-slate-800 bg-blue-500" />
                        <span>экватор</span>
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Повторный клик по ⊙ переключает верхнюю и нижнюю грани
                    </span>
                  </div>
                </div>
              </section>

              {/* 3. Нижняя панель управления простыми формами и инспектора грани */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Панель простых форм и блок диагностики */}
                <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Простые формы кристалла
                        </h3>
                        <p className="text-xs text-slate-500">
                          Регулируйте центральные расстояния D (скорости роста
                          граней по Вульфу) в реальном времени
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleResetForms}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Сбросить формы
                      </button>
                    </div>

                    {/* Список форм */}
                    <div className="mt-3 divide-y divide-slate-100">
                      {forms.map((form) => {
                        const isDegenerate =
                          form.visible && degenerateFormIdSet.has(form.id);
                        const formSymbol = formatFormLabel(
                          form.hkl,
                          crystalSystem,
                          stereoSettings.useBravaisMillerLabels,
                        );
                        return (
                          <div
                            key={form.id}
                            className={`flex flex-wrap items-center gap-3 py-2.5 ${
                              form.visible ? '' : 'opacity-55'
                            }`}
                          >
                            {/* Видимость + цветной маркер + символ {hkl} */}
                            <div className="flex min-w-[150px] items-center gap-2.5">
                              <button
                                type="button"
                                onClick={() => {
                                  handleToggleFormVisibility(form.id);
                                }}
                                aria-label={
                                  form.visible
                                    ? `Скрыть форму ${formSymbol}`
                                    : `Показать форму ${formSymbol}`
                                }
                                title={
                                  form.visible
                                    ? 'Скрыть простую форму'
                                    : 'Включить простую форму'
                                }
                                className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                              >
                                {form.visible ? (
                                  <Eye className="h-3.5 w-3.5 text-blue-600" />
                                ) : (
                                  <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                                )}
                              </button>

                              <span
                                className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-slate-900/15"
                                style={{ backgroundColor: form.color }}
                              />

                              <span
                                className="font-mono text-sm font-semibold text-slate-900"
                                title={`Исходные индексы: {${form.hkl.join(', ')}}`}
                              >
                                {formSymbol}
                              </span>

                              {isDegenerate && (
                                <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                                  Поглощена
                                </span>
                              )}
                            </div>

                            {/* Ползунок центрального расстояния D */}
                            <div className="flex flex-1 items-center gap-3 min-w-[200px]">
                              <span className="font-mono text-xs text-slate-500">
                                D
                              </span>
                              <input
                                type="range"
                                min="0.3"
                                max="3.0"
                                step="0.05"
                                disabled={!form.visible}
                                value={form.distance}
                                onChange={(
                                  e: React.ChangeEvent<HTMLInputElement>,
                                ) => {
                                  handleFormDistanceChange(
                                    form.id,
                                    e.target.value,
                                  );
                                }}
                                className="h-1.5 flex-1 accent-blue-600 cursor-pointer disabled:cursor-not-allowed"
                              />
                              <span className="w-12 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums">
                                {form.distance.toFixed(2)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Блок диагностики и автозамыкания */}
                  {crystal.diagnostics.warnings.length > 0 ? (
                    <div className="mt-3 rounded-lg border border-amber-300/90 bg-amber-50/90 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-2 text-xs text-amber-950 flex-1 min-w-[220px]">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                          <ul className="space-y-1">
                            {crystal.diagnostics.warnings.map((warning) => (
                              <li key={warning}>{warning}</li>
                            ))}
                          </ul>
                        </div>

                        {!crystal.diagnostics.isClosed &&
                          crystal.diagnostics.suggestedClosingForms.length >
                            0 && (
                            <button
                              type="button"
                              onClick={handleAutoCloseCrystal}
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
                        Многогранник замкнут, все активные простые формы выходят
                        на поверхность кристалла.
                      </span>
                    </div>
                  )}
                </div>

                {/* Инспектор грани / полюса */}
                <div className="lg:col-span-5 flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Инспектор грани / полюса
                      </h3>
                      {safeHighlight.hoveredPoleIndex !== null ? (
                        <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                          Наведение
                        </span>
                      ) : (
                        safeHighlight.selectedPoleIndex !== null && (
                          <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            Закреплено
                          </span>
                        )
                      )}
                    </div>

                    {safeHighlight.selectedPoleIndex !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPoleIndex(null);
                        }}
                        title="Снять закрепление выбранной грани"
                        aria-label="Снять закрепление выбранной грани"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        Сбросить
                      </button>
                    )}
                  </div>

                  {inspectedDetails !== null ? (
                    <div className="mt-3 flex flex-1 flex-col justify-between gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-4 w-4 shrink-0 rounded-full ring-1 ring-slate-900/15"
                            style={{
                              backgroundColor: inspectedDetails.pole.color,
                            }}
                          />
                          <span className="font-mono text-base font-bold text-slate-900">
                            {inspectedDetails.poleLabel}
                          </span>
                          <span className="font-mono text-xs text-slate-500">
                            форма {inspectedDetails.formLabel}
                          </span>
                        </div>

                        <span
                          className={
                            inspectedDetails.pole.isPresentOnMesh
                              ? 'rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800'
                              : 'rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800'
                          }
                        >
                          {inspectedDetails.statusText}
                        </span>
                      </div>

                      <dl className="grid grid-cols-2 gap-2.5 text-xs">
                        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                          <dt className="text-slate-500">ID простой формы</dt>
                          <dd className="mt-0.5 font-mono font-semibold text-slate-900 truncate">
                            {inspectedDetails.pole.formId}
                          </dd>
                        </div>

                        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                          <dt className="text-slate-500">Кратность формы</dt>
                          <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                            {inspectedDetails.multiplicity}
                            {inspectedDetails.visibleFacesInForm <
                              inspectedDetails.multiplicity && (
                              <span className="ml-1 font-sans text-[11px] font-normal text-slate-500">
                                (на меше: {inspectedDetails.visibleFacesInForm})
                              </span>
                            )}
                          </dd>
                        </div>

                        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                          <dt className="text-slate-500">Полярный угол ρ</dt>
                          <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                            {inspectedDetails.pole.rho.toFixed(2)}°
                          </dd>
                        </div>

                        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                          <dt className="text-slate-500">Азимут φ</dt>
                          <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                            {inspectedDetails.pole.phi.toFixed(2)}°
                          </dd>
                        </div>

                        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                          <dt className="text-slate-500">
                            Межплоскостное d_hkl
                          </dt>
                          <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                            {inspectedDetails.planeGeom.dSpacing.toFixed(4)} Å
                          </dd>
                        </div>

                        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                          <dt className="text-slate-500">Площадь грани</dt>
                          <dd className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                            {inspectedDetails.pole.isPresentOnMesh
                              ? inspectedDetails.pole.faceArea.toFixed(4)
                              : '—'}
                          </dd>
                        </div>

                        <div className="col-span-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                          <dt className="text-slate-500">Полусфера проекции</dt>
                          <dd className="mt-0.5 font-medium text-slate-900">
                            {formatHemisphereLabel(
                              inspectedDetails.pole.hemisphere,
                              inspectedDetails.pole.pairedPoleIndex !== null,
                            )}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ) : (
                    <div className="mt-3 flex flex-1 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center">
                      <p className="max-w-xs text-xs leading-relaxed text-slate-500">
                        Наведите или кликните на грань в 3D или полюс на
                        стереограмме
                      </p>
                    </div>
                  )}
                </div>
              </section>
            </>
          )
        )}
      </main>
    </div>
  );
}

export default App;