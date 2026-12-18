import { useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Compass,
  Download,
  FilePlus,
  RotateCcw,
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
  SymmetrySetting,
  UnitCellParams,
} from './core/index';
import {
  CrystalCanvas,
  DEFAULT_VIEWER_3D_SETTINGS,
  DEFAULT_VIEWER_STEREO_SETTINGS,
  MillerLabel,
  StereoProjection,
} from './viewer/index';
import type {
  CameraPresetView,
  Viewer3DSettings,
  ViewerHighlightState,
  ViewerStereoSettings,
  ZoneOverlayItem,
} from './viewer/index';
import {
  CRYSTAL_SYSTEM_LABELS_RU,
  CellSymmetryEditor,
  ExportToolbar,
  FormsAndZonesPanel,
  MINERAL_PRESETS,
  MincrystImportModal,
  buildLegendEntries,
  enforceCellConstraints,
} from './ui/index';
import type {
  ExportLegendEntry,
  ExportMetadata,
  MineralPreset,
} from './ui/index';

/** Базовые параметры элементарной ячейки (Å, °) для стартового пустого проекта. */
const DEFAULT_BLANK_CELL: UnitCellParams = {
  a: 5,
  b: 5,
  c: 5,
  alpha: 90,
  beta: 90,
  gamma: 90,
};

/** Базовая пространственная группа симметрии для стартового пустого проекта. */
const DEFAULT_BLANK_SYMMETRY = 'P1';

/** Расширение глобального объекта `window` флагом однофайловой офлайн-сборки. */
type StandaloneWindow = Window & {
  readonly __MENDELEEV_STANDALONE__?: boolean;
};

/** Признак запуска приложения в автономной локальной сборке (`MendeleevCrystal-Local.html` или `file://`). */
const IS_STANDALONE_APP: boolean =
  typeof window !== 'undefined' &&
  (Boolean((window as StandaloneWindow).__MENDELEEV_STANDALONE__) ||
    window.location.protocol === 'file:');

/** Ссылка для скачивания автономной однофайловой офлайн-версии из текущей публикации. */
const OFFLINE_HTML_DOWNLOAD_HREF = `${import.meta.env.BASE_URL}MendeleevCrystal-Local.html`;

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
  readonly seedHkl: MillerIndices;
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

/** Генерирует гарантированно уникальный идентификатор относительно множества `usedTrimmedIds`. */
function allocateUniqueId(
  baseId: string,
  usedTrimmedIds: Set<string>,
): string {
  const cleanBase = baseId.trim();
  let candidate = cleanBase;
  let suffix = 2;
  while (usedTrimmedIds.has(candidate)) {
    candidate = `${cleanBase}-${suffix}`;
    suffix += 1;
  }
  usedTrimmedIds.add(candidate);
  return candidate;
}

/** Формирует заголовок кристалла для метаданных экспорта из названия и формулы вещества. */
function buildExportTitle(
  substanceName: string,
  substanceFormula: string,
  activePreset: MineralPreset | null,
): string {
  const cleanName = substanceName.trim();
  const cleanFormula = substanceFormula.trim();
  if (cleanName.length > 0 && cleanFormula.length > 0) {
    if (
      activePreset !== null &&
      cleanName === activePreset.name &&
      cleanFormula === activePreset.formula
    ) {
      return cleanName;
    }
    return `${cleanName} (${cleanFormula})`;
  }
  if (cleanName.length > 0) {
    return cleanName;
  }
  if (cleanFormula.length > 0) {
    return cleanFormula;
  }
  return '';
}

/** Форматирует подпись кристаллографического пояса `[uvw]` для панели стереограммы. */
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
    `${CRYSTAL_SYSTEM_LABELS_RU[symmetry.pointGroup.system]} (${symmetry.pointGroup.system})`,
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

/** Главный интерактивный двухпанельный стенд и конструктор кристаллов MendeleevCrystal (`3D ↔ SVG`). */
export function App(): React.JSX.Element {
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [substanceName, setSubstanceName] = useState<string>('');
  const [substanceFormula, setSubstanceFormula] = useState<string>('');
  const [cell, setCell] = useState<UnitCellParams>(DEFAULT_BLANK_CELL);
  const [symmetry, setSymmetry] = useState<string | number>(
    DEFAULT_BLANK_SYMMETRY,
  );
  const [setting, setSetting] = useState<SymmetrySetting | undefined>(
    undefined,
  );
  const [lockConstraints, setLockConstraints] = useState<boolean>(true);
  const [isMincrystModalOpen, setIsMincrystModalOpen] =
    useState<boolean>(false);
  const [forms, setForms] = useState<readonly SimpleFormInput[]>([]);
  const [zones, setZones] = useState<readonly ZoneOverlayItem[]>([]);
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const activePreset: MineralPreset | null = useMemo(
    () =>
      activePresetId !== null
        ? (MINERAL_PRESETS.find((item) => item.id === activePresetId) ?? null)
        : null,
    [activePresetId],
  );

  const buildResult = useMemo((): CrystalBuildResult => {
    try {
      const data = buildCrystal({
        cell,
        symmetry,
        setting,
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
  }, [cell, symmetry, setting, forms]);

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

  const formMultiplicityMap = useMemo((): Readonly<Record<string, number>> => {
    if (crystal === null) {
      return {};
    }
    const counts: Record<string, number> = {};
    for (const pole of crystal.projection.poles) {
      counts[pole.formId] = (counts[pole.formId] ?? 0) + 1;
    }
    return counts;
  }, [crystal]);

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
      seedHkl,
      multiplicity,
      visibleFacesInForm,
      statusText: pole.isPresentOnMesh ? 'Видима на кристалле' : 'Поглощена',
    };
  }, [crystal, inspectedPoleIndex, forms]);

  const handleNewBlankCrystal = (): void => {
    setActivePresetId(null);
    setSubstanceName('');
    setSubstanceFormula('');
    setCell(DEFAULT_BLANK_CELL);
    setSymmetry(DEFAULT_BLANK_SYMMETRY);
    setSetting(undefined);
    setForms([]);
    setZones([]);
    setHoveredPoleIndex(null);
    setSelectedPoleIndex(null);
    setCameraPreset((prev) => ({
      view: 'isometric',
      nonce: prev.nonce + 1,
    }));
  };

  const handleSelectPreset = (presetId: string): void => {
    if (presetId === '') {
      handleNewBlankCrystal();
      return;
    }
    const nextPreset = MINERAL_PRESETS.find((item) => item.id === presetId);
    if (nextPreset === undefined) {
      return;
    }
    setActivePresetId(nextPreset.id);
    setSubstanceName(nextPreset.name);
    setSubstanceFormula(nextPreset.formula);
    setCell(nextPreset.cell);
    setSymmetry(nextPreset.symmetry);
    setSetting(nextPreset.setting);
    setForms(nextPreset.forms);
    setZones(nextPreset.defaultZones ?? []);
    setHoveredPoleIndex(null);
    setSelectedPoleIndex(null);
    setCameraPreset((prev) => ({
      view: 'isometric',
      nonce: prev.nonce + 1,
    }));
  };

  const handleChangeCell = (nextCell: UnitCellParams): void => {
    setCell(nextCell);
  };

  const handleChangeSymmetry = (
    nextSymmetry: string | number,
    nextSetting: SymmetrySetting | undefined,
    nextCell: UnitCellParams,
  ): void => {
    setSymmetry(nextSymmetry);
    setSetting(nextSetting);
    setCell(nextCell);
    setHoveredPoleIndex(null);
    setSelectedPoleIndex(null);
  };

  const handleToggleLockConstraints = (locked: boolean): void => {
    setLockConstraints(locked);
    if (locked && crystal !== null) {
      setCell((prevCell) =>
        enforceCellConstraints(
          prevCell,
          crystal.symmetry.pointGroup.system,
          crystal.symmetry.pointGroup.setting,
        ),
      );
    }
  };

  const handleAddForm = (
    hkl: MillerIndices,
    distance: number,
    color: string,
  ): void => {
    if (!Number.isFinite(distance) || distance <= 0) {
      return;
    }
    const roundedDistance = Math.round(distance * 10000) / 10000;
    setForms((prevForms) => {
      const usedIds = new Set<string>(prevForms.map((f) => f.id.trim()));
      const baseId = `form-${hkl[0]}_${hkl[1]}_${hkl[2]}`;
      const uniqueId = allocateUniqueId(baseId, usedIds);
      const nextForm: SimpleFormInput = {
        id: uniqueId,
        hkl,
        distance: roundedDistance,
        color,
        visible: true,
      };
      return [...prevForms, nextForm];
    });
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

  const handleChangeFormDistance = (
    formId: string,
    distance: number,
  ): void => {
    if (!Number.isFinite(distance) || distance <= 0) {
      return;
    }
    const rounded = Math.round(distance * 10000) / 10000;
    setForms((prev) =>
      prev.map((form) =>
        form.id === formId ? { ...form, distance: rounded } : form,
      ),
    );
  };

  const handleChangeFormColor = (formId: string, color: string): void => {
    setForms((prev) =>
      prev.map((form) => (form.id === formId ? { ...form, color } : form)),
    );
  };

  const handleRemoveForm = (formId: string): void => {
    setForms((prev) => prev.filter((form) => form.id !== formId));
    setHoveredPoleIndex(null);
    setSelectedPoleIndex(null);
  };

  const handleResetForms = (): void => {
    setForms(activePreset !== null ? activePreset.forms : []);
    setHoveredPoleIndex(null);
    setSelectedPoleIndex(null);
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
      const closingForms: SimpleFormInput[] = suggested.map((hkl) => ({
        id: allocateUniqueId(`closing-${hkl[0]}_${hkl[1]}_${hkl[2]}`, usedIds),
        hkl,
        distance: targetDistance,
        color: '#10b981',
        visible: true,
      }));
      return [...prevForms, ...closingForms];
    });
  };

  const handleApplyMincrystForms = (
    importedForms: readonly SimpleFormInput[],
    mode: 'replace' | 'append',
  ): void => {
    setForms((prevForms) => {
      if (mode === 'replace') {
        const usedIds = new Set<string>();
        return importedForms.map((form) => {
          const baseId =
            form.id.trim().length > 0
              ? form.id.trim()
              : `import-${form.hkl[0]}_${form.hkl[1]}_${form.hkl[2]}`;
          const uniqueId = allocateUniqueId(baseId, usedIds);
          return uniqueId === form.id ? form : { ...form, id: uniqueId };
        });
      }
      const usedIds = new Set<string>(prevForms.map((f) => f.id.trim()));
      const appended = importedForms.map((form) => {
        const baseId =
          form.id.trim().length > 0
            ? form.id.trim()
            : `import-${form.hkl[0]}_${form.hkl[1]}_${form.hkl[2]}`;
        const uniqueId = allocateUniqueId(baseId, usedIds);
        return uniqueId === form.id ? form : { ...form, id: uniqueId };
      });
      return [...prevForms, ...appended];
    });
    setHoveredPoleIndex(null);
    setSelectedPoleIndex(null);
  };

  const handleAddZone = (uvw: MillerIndices, color: string): void => {
    setZones((prevZones) => {
      const usedIds = new Set<string>(prevZones.map((z) => z.id.trim()));
      const baseId = `zone-${uvw[0]}_${uvw[1]}_${uvw[2]}`;
      const uniqueId = allocateUniqueId(baseId, usedIds);
      const nextZone: ZoneOverlayItem = {
        id: uniqueId,
        uvw,
        color,
        visible: true,
      };
      return [...prevZones, nextZone];
    });
  };

  const handleToggleZone = (zoneId: string): void => {
    setZones((prev) =>
      prev.map((zone) =>
        zone.id === zoneId ? { ...zone, visible: !zone.visible } : zone,
      ),
    );
  };

  const handleRemoveZone = (zoneId: string): void => {
    setZones((prev) => prev.filter((zone) => zone.id !== zoneId));
  };

  const crystalSystem: CrystalSystem =
    crystal !== null ? crystal.symmetry.pointGroup.system : 'cubic';
  const supportsBravaisMiller =
    crystalSystem === 'trigonal' || crystalSystem === 'hexagonal';
  const hasVisibleForms = forms.some((form) => form.visible);

  const exportTitle = useMemo(
    () => buildExportTitle(substanceName, substanceFormula, activePreset),
    [substanceName, substanceFormula, activePreset],
  );

  const exportMetadata = useMemo((): ExportMetadata => {
    if (crystal === null) {
      return {
        title: exportTitle,
        symmetryLabel: String(symmetry),
        cell,
        isClosed: false,
        vertexCount: 0,
        edgeCount: 0,
        faceCount: 0,
        volume: null,
        surfaceArea: null,
      };
    }
    return {
      title: exportTitle,
      symmetryLabel: formatSymmetryBadge(crystal.symmetry),
      cell,
      isClosed: crystal.mesh.isClosed,
      vertexCount: crystal.mesh.vertices.length,
      edgeCount: crystal.mesh.edges.length,
      faceCount: crystal.mesh.faces.length,
      volume: crystal.mesh.volume,
      surfaceArea: crystal.mesh.surfaceArea,
    };
  }, [crystal, exportTitle, symmetry, cell]);

  const legendEntries = useMemo((): readonly ExportLegendEntry[] => {
    if (crystal === null) {
      return [];
    }
    return buildLegendEntries(
      forms,
      crystalSystem,
      stereoSettings.useBravaisMillerLabels,
      formMultiplicityMap,
      crystal.diagnostics.degenerateFormIds,
      stereoSettings.negativeIndexStyle,
    );
  }, [
    crystal,
    forms,
    crystalSystem,
    stereoSettings.useBravaisMillerLabels,
    stereoSettings.negativeIndexStyle,
    formMultiplicityMap,
  ]);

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
                  {!hasVisibleForms ? (
                    <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                      Нет форм
                    </span>
                  ) : crystal.diagnostics.isClosed ? (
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
            {/* Кнопка нового проекта, компактный селектор шаблонов и ссылка на офлайн-версию */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleNewBlankCrystal}
                title="Очистить рабочую область и начать новый кристалл с пустого листа"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <FilePlus className="h-3.5 w-3.5 text-blue-600" />
                Новый кристалл
              </button>
              <select
                aria-label="Шаблоны минералов"
                value={activePresetId ?? ''}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                  handleSelectPreset(e.target.value);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300 hover:bg-white focus:border-blue-500 focus:bg-white focus:outline-none cursor-pointer"
              >
                <option value="">Шаблоны минералов (пустой)…</option>
                {MINERAL_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
              </select>
              {IS_STANDALONE_APP ? (
                <span className="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800">
                  Локальная версия
                </span>
              ) : (
                <a
                  href={OFFLINE_HTML_DOWNLOAD_HREF}
                  download="MendeleevCrystal-Local.html"
                  title="Скачать автономную локальную версию MendeleevCrystal в одном HTML-файле (работает без интернета)"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-800 shadow-2xs transition-colors hover:border-blue-300 hover:bg-blue-100"
                >
                  <Download className="h-3.5 w-3.5 text-blue-600" />
                  Офлайн HTML
                </a>
              )}
            </div>
          </div>
          {/* Подстрока названия/формулы вещества, живых параметров ячейки и экспорта в 1 клик */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-100 pt-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <input
                type="text"
                value={substanceName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setSubstanceName(e.target.value);
                }}
                placeholder="Название вещества (не задано)"
                aria-label="Название вещества"
                className="w-56 max-w-full rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-1 text-xs font-semibold text-slate-800 placeholder:font-normal placeholder:text-slate-400 transition-colors focus:border-blue-500 focus:bg-white focus:outline-none"
              />
              <input
                type="text"
                value={substanceFormula}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  setSubstanceFormula(e.target.value);
                }}
                placeholder="Формула / заметка"
                aria-label="Химическая формула или заметка"
                className="w-52 max-w-full rounded-md border border-slate-200 bg-slate-50/70 px-2.5 py-1 text-xs text-slate-700 placeholder:text-slate-400 transition-colors focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                a={cell.a} b={cell.b} c={cell.c} Å · α={cell.alpha}° β=
                {cell.beta}° γ={cell.gamma}°
              </span>
              <ExportToolbar
                canvasRef={canvasRef}
                svgRef={svgRef}
                metadata={exportMetadata}
                legendEntries={legendEntries}
                disabled={crystal === null}
              />
            </div>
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
              onClick={() => {
                if (activePreset !== null) {
                  handleSelectPreset(activePreset.id);
                } else {
                  handleNewBlankCrystal();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {activePreset !== null ? 'Сбросить к пресету' : 'Новый кристалл'}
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
                      canvasRef={canvasRef}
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
                    <button
                      type="button"
                      aria-pressed={
                        stereoSettings.negativeIndexStyle === 'overline'
                      }
                      onClick={() => {
                        setStereoSettings((prev) => ({
                          ...prev,
                          negativeIndexStyle:
                            prev.negativeIndexStyle === 'overline'
                              ? 'minus'
                              : 'overline',
                        }));
                      }}
                      title="Переключить стиль отрицательных индексов Миллера: надстрочная черта или знак минус"
                      className={getToggleChipClass(
                        stereoSettings.negativeIndexStyle === 'overline',
                      )}
                    >
                      {stereoSettings.negativeIndexStyle === 'overline' ? (
                        <span>
                          Индекс:{' '}
                          <span className="inline-block border-t-[1.5px] border-current leading-none pt-0.5 font-mono">
                            h
                          </span>
                        </span>
                      ) : (
                        'Индекс: −h'
                      )}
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
                    {zones.length > 0 &&
                      zones.map((zone) => (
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
                        svgRef={svgRef}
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
              {/* 3. Нижняя рабочая зона: Симметрия + Инспектор (слева) и Формы + Пояса (справа) */}
              <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* Левая колонка: CellSymmetryEditor + Инспектор грани / полюса */}
                <div className="xl:col-span-5 flex flex-col gap-4">
                  <CellSymmetryEditor
                    cell={cell}
                    symmetry={symmetry}
                    setting={setting}
                    resolvedSymmetry={crystal.symmetry}
                    cellWarnings={crystal.diagnostics.cellWarnings}
                    lockConstraints={lockConstraints}
                    onChangeCell={handleChangeCell}
                    onChangeSymmetry={handleChangeSymmetry}
                    onToggleLockConstraints={handleToggleLockConstraints}
                  />
                  {/* Компактная карточка «Инспектор грани / полюса» */}
                  <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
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
                      <div className="mt-3 flex flex-col gap-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="h-4 w-4 shrink-0 rounded-full ring-1 ring-slate-900/15"
                              style={{
                                backgroundColor: inspectedDetails.pole.color,
                              }}
                            />
                            <MillerLabel
                              hkl={inspectedDetails.pole.hkl}
                              system={crystalSystem}
                              useBravaisMiller={
                                stereoSettings.useBravaisMillerLabels
                              }
                              brackets="pole"
                              negativeStyle={stereoSettings.negativeIndexStyle}
                              className="font-mono text-base font-bold text-slate-900"
                            />
                            <span className="font-mono text-xs text-slate-500">
                              форма{' '}
                              <MillerLabel
                                hkl={inspectedDetails.seedHkl}
                                system={crystalSystem}
                                useBravaisMiller={
                                  stereoSettings.useBravaisMillerLabels
                                }
                                brackets="form"
                                negativeStyle={
                                  stereoSettings.negativeIndexStyle
                                }
                              />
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
                                  (на меше: {inspectedDetails.visibleFacesInForm}
                                  )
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
                            <dt className="text-slate-500">
                              Полусфера проекции
                            </dt>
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
                      <div className="mt-3 flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center">
                        <p className="max-w-xs text-xs leading-relaxed text-slate-500">
                          Наведите или кликните на грань в 3D или полюс на
                          стереограмме
                        </p>
                      </div>
                    )}
                  </div>
                </div>
                {/* Правая колонка: FormsAndZonesPanel */}
                <div className="xl:col-span-7">
                  <FormsAndZonesPanel
                    forms={forms}
                    zones={zones}
                    crystalSystem={crystalSystem}
                    useBravaisMillerLabels={
                      stereoSettings.useBravaisMillerLabels
                    }
                    negativeIndexStyle={stereoSettings.negativeIndexStyle}
                    diagnostics={crystal.diagnostics}
                    formMultiplicityMap={formMultiplicityMap}
                    onAddForm={handleAddForm}
                    onToggleFormVisibility={handleToggleFormVisibility}
                    onChangeFormDistance={handleChangeFormDistance}
                    onChangeFormColor={handleChangeFormColor}
                    onRemoveForm={handleRemoveForm}
                    onResetForms={handleResetForms}
                    onOpenMincrystImport={() => {
                      setIsMincrystModalOpen(true);
                    }}
                    onAutoCloseCrystal={handleAutoCloseCrystal}
                    onAddZone={handleAddZone}
                    onToggleZone={handleToggleZone}
                    onRemoveZone={handleRemoveZone}
                  />
                </div>
              </section>
            </>
          )
        )}
      </main>
      {/* Модальное окно импорта таблиц JCPDS / MINCRYST */}
      {crystal !== null && (
        <MincrystImportModal
          isOpen={isMincrystModalOpen}
          lattice={crystal.lattice}
          pointGroup={crystal.symmetry.pointGroup}
          useBravaisMillerLabels={stereoSettings.useBravaisMillerLabels}
          negativeIndexStyle={stereoSettings.negativeIndexStyle}
          onClose={() => {
            setIsMincrystModalOpen(false);
          }}
          onApplyForms={handleApplyMincrystForms}
        />
      )}
    </div>
  );
}

export default App;