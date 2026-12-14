import { useState } from 'react';
import type * as React from 'react';
import {
  AlertCircle,
  Download,
  FileCode2,
  FileImage,
  Image,
  Loader2,
} from 'lucide-react';
import {
  exportCombinedReportPng,
  exportCrystal3DPng,
  exportStereoPng,
  exportStereoSvg,
} from './exportUtils';
import type { ExportLegendEntry, ExportMetadata } from './exportUtils';

/** Входные свойства компактной панели экспорта кристаллографических отчётов `ExportToolbar`. */
export interface ExportToolbarProps {
  /** Ссылка на живой WebGL `<canvas>` компонента `CrystalCanvas`. */
  readonly canvasRef: React.RefObject<HTMLCanvasElement | null>;
  /** Ссылка на живой векторный `<svg>` компонента `StereoProjection`. */
  readonly svgRef: React.RefObject<SVGSVGElement | null>;
  /** Сводные кристаллографические и геометрические метаданные кристалла для шапки и метрики. */
  readonly metadata: ExportMetadata;
  /** Записи легенды цветов всех активных простых форм `{hkl}` / `{hkil}`. */
  readonly legendEntries: readonly ExportLegendEntry[];
  /** Принудительная блокировка кнопок экспорта. */
  readonly disabled?: boolean;
}

/** Идентификатор выполняемой операции экспорта. */
type ExportAction = '3d-png' | 'stereo-svg' | 'stereo-png' | 'report-png';

/** Описание одной кнопки в группе экспорта. */
interface ExportButtonSpec {
  readonly action: ExportAction;
  readonly label: string;
  readonly title: string;
  readonly Icon: typeof Download;
  readonly isAccent: boolean;
}

/** Конфигурация четырёх кнопок экспорта в 1 клик. */
const EXPORT_BUTTON_SPECS: readonly ExportButtonSpec[] = [
  {
    action: '3d-png',
    label: 'PNG 3D',
    title:
      'Скачать PNG-снимок 3D-полиэдра Вульфа с легендой простых форм и метрикой (1600×1060)',
    Icon: Image,
    isAccent: false,
  },
  {
    action: 'stereo-svg',
    label: 'SVG 2D',
    title:
      'Скачать автономный векторный SVG-отчёт гномостереографической проекции с легендой',
    Icon: FileCode2,
    isAccent: false,
  },
  {
    action: 'stereo-png',
    label: 'PNG 2D',
    title:
      'Скачать растровый PNG-отчёт гномостереографической проекции в высоком разрешении (2×)',
    Icon: FileImage,
    isAccent: false,
  },
  {
    action: 'report-png',
    label: 'Отчёт PNG',
    title:
      'Скачать сводный лист отчёта PNG: 3D-полиэдр + стереопроекция + легенда + метрика (1920×1160)',
    Icon: Download,
    isAccent: true,
  },
];

/**
 * Компактная панель экспорта кристаллографических отчётов в 1 клик:
 * снимок 3D-полиэдра (PNG), векторная и растровая стереопроекции (SVG / PNG)
 * и сводный публикационный лист отчёта (PNG).
 */
export function ExportToolbar({
  canvasRef,
  svgRef,
  metadata,
  legendEntries,
  disabled = false,
}: ExportToolbarProps): React.JSX.Element {
  const [busyAction, setBusyAction] = useState<ExportAction | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const isLocked = disabled || busyAction !== null;

  const handleExport = async (action: ExportAction): Promise<void> => {
    if (disabled || busyAction !== null) {
      return;
    }

    setExportError(null);
    setBusyAction(action);

    try {
      switch (action) {
        case '3d-png': {
          const canvasEl = canvasRef.current;
          if (canvasEl === null) {
            throw new Error(
              '3D-холст ещё не инициализирован для экспорта PNG.',
            );
          }
          await exportCrystal3DPng(canvasEl, metadata, legendEntries);
          break;
        }
        case 'stereo-svg': {
          const svgEl = svgRef.current;
          if (svgEl === null) {
            throw new Error(
              'SVG-стереограмма недоступна для векторного экспорта.',
            );
          }
          exportStereoSvg(svgEl, metadata, legendEntries);
          break;
        }
        case 'stereo-png': {
          const svgEl = svgRef.current;
          if (svgEl === null) {
            throw new Error('SVG-стереограмма недоступна для экспорта PNG.');
          }
          await exportStereoPng(svgEl, metadata, legendEntries);
          break;
        }
        case 'report-png': {
          const canvasEl = canvasRef.current;
          const svgEl = svgRef.current;
          if (canvasEl === null || svgEl === null) {
            throw new Error(
              'Для сводного отчёта требуются активные 3D-холст и 2D-стереограмма.',
            );
          }
          await exportCombinedReportPng(
            canvasEl,
            svgEl,
            metadata,
            legendEntries,
          );
          break;
        }
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : 'Не удалось сформировать файл отчёта.';
      setExportError(message);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <div
        role="group"
        aria-label="Экспорт кристаллографических отчётов"
        className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5"
      >
        {EXPORT_BUTTON_SPECS.map((spec) => {
          const isBusy = busyAction === spec.action;
          const IconComponent = spec.Icon;
          const buttonClass = spec.isAccent
            ? 'inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-blue-700 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60'
            : 'inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55';

          return (
            <button
              key={spec.action}
              type="button"
              disabled={isLocked}
              aria-busy={isBusy}
              title={spec.title}
              onClick={() => {
                void handleExport(spec.action);
              }}
              className={buttonClass}
            >
              {isBusy ? (
                <Loader2
                  className="h-3.5 w-3.5 shrink-0 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <IconComponent
                  className={
                    spec.isAccent
                      ? 'h-3.5 w-3.5 shrink-0'
                      : 'h-3.5 w-3.5 shrink-0 text-slate-500'
                  }
                  aria-hidden="true"
                />
              )}
              <span>{spec.label}</span>
            </button>
          );
        })}
      </div>

      {exportError !== null && (
        <span
          role="alert"
          title={exportError}
          className="inline-flex max-w-xs items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-800"
        >
          <AlertCircle
            className="h-3.5 w-3.5 shrink-0 text-red-600"
            aria-hidden="true"
          />
          <span className="truncate">{exportError}</span>
        </span>
      )}
    </div>
  );
}