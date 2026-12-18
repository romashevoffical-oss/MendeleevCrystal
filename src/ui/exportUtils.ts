import type {
  CrystalSystem,
  SimpleFormInput,
  UnitCellParams,
} from '../core/index';
import { buildStructuredMillerLabel } from '../viewer/index';
import type {
  NegativeIndexStyle,
  StructuredMillerLabel,
} from '../viewer/index';

/** Запись легенды цветов одной видимой простой кристаллографической формы `{hkl}` для экспорта. */
export interface ExportLegendEntry {
  /** Уникальный идентификатор простой формы (`SimpleFormInput.id`). */
  readonly id: string;
  /** Чистая текстовая запись символа формы `{hkl}` или `{hkil}` (например, `'{2 0 -2 -1}'`). */
  readonly symbol: string;
  /** Цвет граней и маркеров простой формы (CSS/HEX-строка). */
  readonly color: string;
  /** Центральное расстояние `D` от начала координат до плоскостей формы. */
  readonly distance: number;
  /** Кратность (число эквивалентных граней в орбите) простой формы. */
  readonly multiplicity: number;
  /** Признак полного поглощения формы другими гранями на 3D-многограннике. */
  readonly isAbsorbed: boolean;
  /** Структурированное представление индексов Миллера / Бравэ — Миллера для чёткого рендера в SVG и Canvas 2D. */
  readonly structuredLabel?: StructuredMillerLabel;
  /** Стиль отображения отрицательных индексов (`'overline'` или `'minus'`). */
  readonly negativeStyle?: NegativeIndexStyle;
}

/** Сводные кристаллографические и геометрические метаданные кристалла для экспортируемого отчёта. */
export interface ExportMetadata {
  /** Название кристалла или активного пресета (например, `'Турмалин'`). */
  readonly title: string;
  /** Сводная строка симметрии (например, `'R3m · 3m · 3m1 · тригональная'`). */
  readonly symmetryLabel: string;
  /** Линейные (в Å) и угловые (в °) параметры элементарной ячейки. */
  readonly cell: UnitCellParams;
  /** Признак замкнутости построенного 3D-многогранника Вульфа. */
  readonly isClosed: boolean;
  /** Число уникальных вершин многогранника (`V`). */
  readonly vertexCount: number;
  /** Число уникальных рёбер многогранника (`E`). */
  readonly edgeCount: number;
  /** Число полигональных граней многогранника (`F`). */
  readonly faceCount: number;
  /** Точный объём замкнутого многогранника (`null` для открытых форм). */
  readonly volume: number | null;
  /** Полная площадь поверхности замкнутого многогранника (`null` для открытых форм). */
  readonly surfaceArea: number | null;
}

/** Максимальная длина ASCII-слага названия кристалла в имени файла экспорта. */
const MAX_FILENAME_SLUG_LENGTH = 36;
/** Ширина автономного векторного SVG-отчёта стереопроекции (в px). */
const STANDALONE_SVG_WIDTH = 900;
/** Минимальная высота автономного векторного SVG-отчёта стереопроекции (в px). */
const STANDALONE_SVG_MIN_HEIGHT = 690;
/** Вертикальный резерв правой колонки SVG-отчёта под шапку, заголовок, метрику и подпись (в px). */
const STANDALONE_SVG_VERTICAL_RESERVE = 270;
/** Шаг одной строки списка простых форм в правой колонке SVG-отчёта (в px). */
const STANDALONE_SVG_LEGEND_ROW_STEP = 30;
/** Масштаб растеризации автономного SVG-отчёта стереопроекции в PNG (`2×` → `1800px` по ширине). */
const STEREO_PNG_RASTER_SCALE = 2;
/** Ширина публикационного PNG-снимка 3D-кристалла с легендой (в px). */
const EXPORT_3D_CANVAS_WIDTH = 1600;
/** Высота публикационного PNG-снимка 3D-кристалла с легендой (в px). */
const EXPORT_3D_CANVAS_HEIGHT = 1060;
/** Ширина сводного публикационного листа отчёта `3D + Стереопроекция + Легенда` (в px). */
const COMBINED_REPORT_WIDTH = 1920;
/** Высота сводного публикационного листа отчёта `3D + Стереопроекция + Легенда` (в px). */
const COMBINED_REPORT_HEIGHT = 1160;
/** Задержка перед освобождением временного `ObjectURL` после скачивания файла (в мс). */
const OBJECT_URL_REVOKE_DELAY_MS = 1000;
/** Единая подпись символов полусфер гномостереографической проекции для легенды отчётов. */
const HEMISPHERE_LEGEND_CAPTION =
  '• верхняя  ○ нижняя  ⊙ обе  ● экватор';
/** Семейство шрифтов без засечек для SVG и Canvas 2D. */
const SANS_FONT_STACK =
  "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
/** Семейство моноширинных шрифтов для индексов Миллера и численных параметров в SVG и Canvas 2D. */
const MONO_FONT_STACK =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

/** Таблица экранирования 5 базовых спецсимволов XML 1.0. */
const XML_ENTITY_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

/** Таблица транслитерации строчных букв русского алфавита в ASCII-латиницу для имён файлов. */
const CYRILLIC_TO_ASCII_MAP: Readonly<Record<string, string>> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

/** Таблица перевода подстрочных и надстрочных Unicode-цифр химических формул в ASCII-цифры. */
const UNICODE_SCRIPT_DIGIT_MAP: Readonly<Record<string, string>> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
};

/**
 * Форматирует конечное число до `maxDecimals` знаков после запятой без хвостовых нулей и `-0`.
 */
function formatCleanDecimal(value: number, maxDecimals: number = 4): string {
  if (!Number.isFinite(value)) {
    return String(value);
  }
  const normalized = Math.abs(value) < 1e-12 ? 0 : value;
  const fixed = normalized.toFixed(maxDecimals);
  if (maxDecimals <= 0) {
    return fixed === '-0' ? '0' : fixed;
  }
  const trimmed = fixed
    .replace(/\.0+$/, '')
    .replace(/(\.\d*?[1-9])0+$/, '$1');
  return trimmed === '-0' || trimmed === '' ? '0' : trimmed;
}

/**
 * Вычисляет полную высоту автономного SVG-отчёта с учётом числа видимых простых форм.
 */
function computeStandaloneSvgHeight(legendCount: number): number {
  const effectiveRows = Math.max(legendCount, 1);
  return Math.max(
    STANDALONE_SVG_MIN_HEIGHT,
    STANDALONE_SVG_VERTICAL_RESERVE +
      effectiveRows * STANDALONE_SVG_LEGEND_ROW_STEP,
  );
}

/**
 * Форматирует значение объёма или площади поверхности для карточки метрики.
 */
function formatMetricValue(
  isClosed: boolean,
  metricValue: number | null,
): string {
  if (!isClosed || metricValue === null || !Number.isFinite(metricValue)) {
    return '—';
  }
  return metricValue.toFixed(3);
}

/**
 * Обрезает длинную текстовую строку с многоточием под ограничение длины для шапок Canvas.
 */
function truncateText(value: string, maxChars: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }
  return `${trimmed.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

/**
 * Формирует безопасную SVG-разметку символа простой формы `{hkl}` / `{hkil}` для легенды:
 * в режиме `'overline'` оборачивает отрицательные цифры в `<tspan text-decoration="overline">`,
 * а в режиме `'minus'` использует типографский знак минус `−`.
 */
function renderLegendSymbolSvg(entry: ExportLegendEntry): string {
  if (entry.structuredLabel === undefined) {
    return escapeXml(entry.symbol);
  }
  const s = entry.structuredLabel;
  const style: NegativeIndexStyle = entry.negativeStyle ?? 'overline';

  if (style === 'minus') {
    const separator = s.separated ? ' ' : '';
    const body = s.tokens
      .map((t) => (t.isNegative ? `−${t.digits}` : t.digits))
      .join(separator);
    return escapeXml(`${s.openBracket}${body}${s.closeBracket}`);
  }

  let markup = escapeXml(s.openBracket);
  for (let idx = 0; idx < s.tokens.length; idx += 1) {
    const t = s.tokens[idx];
    if (idx > 0 && s.separated) {
      markup += ' ';
    } else if (idx > 0 && t.isNegative && s.tokens[idx - 1].isNegative) {
      markup += '\u200A';
    }
    const safeDigits = escapeXml(t.digits);
    markup += t.isNegative
      ? `<tspan text-decoration="overline">${safeDigits}</tspan>`
      : `<tspan>${safeDigits}</tspan>`;
  }
  markup += escapeXml(s.closeBracket);
  return markup;
}

/**
 * Рисует символ простой формы `{hkl}` / `{hkil}` на Canvas 2D с ровной геометрической чертой
 * над отрицательными цифрами (или типографским знаком минус `−`) и возвращает точную ширину в px.
 */
function drawCanvasMillerSymbol(
  ctx: CanvasRenderingContext2D,
  entry: ExportLegendEntry,
  startX: number,
  centerY: number,
  fontSize: number,
): number {
  ctx.font = `700 ${fontSize}px ${MONO_FONT_STACK}`;
  ctx.fillStyle = entry.isAbsorbed ? '#64748b' : '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  if (entry.structuredLabel === undefined) {
    ctx.fillText(entry.symbol, startX, centerY);
    return ctx.measureText(entry.symbol).width;
  }

  const s = entry.structuredLabel;
  const style: NegativeIndexStyle = entry.negativeStyle ?? 'overline';

  if (style === 'minus') {
    const separator = s.separated ? ' ' : '';
    const body = s.tokens
      .map((t) => (t.isNegative ? `−${t.digits}` : t.digits))
      .join(separator);
    const minusText = `${s.openBracket}${body}${s.closeBracket}`;
    ctx.fillText(minusText, startX, centerY);
    return ctx.measureText(minusText).width;
  }

  let cursorX = startX;
  ctx.fillText(s.openBracket, cursorX, centerY);
  cursorX += ctx.measureText(s.openBracket).width;

  const spaceWidth = s.separated ? ctx.measureText(' ').width : 0;
  const negativeGap = fontSize * 0.14;
  const barY = centerY - fontSize * 0.56;
  const barHeight = Math.max(1.2, fontSize * 0.095);

  for (let idx = 0; idx < s.tokens.length; idx += 1) {
    const t = s.tokens[idx];
    if (idx > 0 && s.separated) {
      cursorX += spaceWidth;
    } else if (idx > 0 && t.isNegative && s.tokens[idx - 1].isNegative) {
      cursorX += negativeGap;
    }
    ctx.fillText(t.digits, cursorX, centerY);
    const tokenWidth = ctx.measureText(t.digits).width;
    if (t.isNegative) {
      ctx.fillRect(
        cursorX + 0.5,
        barY,
        Math.max(tokenWidth - 1, 2),
        barHeight,
      );
    }
    cursorX += tokenWidth;
  }

  ctx.fillText(s.closeBracket, cursorX, centerY);
  cursorX += ctx.measureText(s.closeBracket).width;

  return cursorX - startX;
}

/**
 * Экранирует спецсимволы XML (`&`, `<`, `>`, `"`, `'`) для безопасной подстановки текста и атрибутов в SVG.
 *
 * @param value Исходная произвольная строка.
 * @returns Строка с заменёнными XML-сущностями.
 */
export function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => XML_ENTITY_MAP[ch] ?? ch);
}

/**
 * Форматирует компактную сводку линейных и угловых параметров элементарной ячейки
 * вида `a = 5.64, b = 5.64, c = 5.64 Å · α = 90°, β = 90°, γ = 90°` (до 4 знаков без лишних нулей).
 *
 * @param cell Параметры элементарной ячейки кристалла.
 * @returns Отформатированная строка параметров ячейки.
 */
export function formatCellSummary(cell: UnitCellParams): string {
  const a = formatCleanDecimal(cell.a, 4);
  const b = formatCleanDecimal(cell.b, 4);
  const c = formatCleanDecimal(cell.c, 4);
  const alpha = formatCleanDecimal(cell.alpha, 4);
  const beta = formatCleanDecimal(cell.beta, 4);
  const gamma = formatCleanDecimal(cell.gamma, 4);
  return `a = ${a}, b = ${b}, c = ${c} Å · α = ${alpha}°, β = ${beta}°, γ = ${gamma}°`;
}

/**
 * Формирует безопасное ASCII-имя экспортируемого файла вида `mendeleevcrystal-${slug}-${suffix}.${ext}`
 * с транслитерацией кириллицы, нормализацией индексов формул и ограничением длины слага до 36 символов.
 *
 * @param title Название кристалла или пресета (на русском или английском языке).
 * @param suffix Тип экспортируемого представления (`'3d'`, `'stereo'` или `'report'`).
 * @param ext Расширение целевого файла (`'png'` или `'svg'`).
 * @returns Готовое безопасное имя файла для скачивания.
 */
export function buildExportFilename(
  title: string,
  suffix: '3d' | 'stereo' | 'report',
  ext: 'png' | 'svg',
): string {
  const lower = title.toLowerCase();
  let transliterated = '';
  for (const ch of lower) {
    if (Object.prototype.hasOwnProperty.call(CYRILLIC_TO_ASCII_MAP, ch)) {
      transliterated += CYRILLIC_TO_ASCII_MAP[ch];
    } else if (
      Object.prototype.hasOwnProperty.call(UNICODE_SCRIPT_DIGIT_MAP, ch)
    ) {
      transliterated += UNICODE_SCRIPT_DIGIT_MAP[ch];
    } else {
      transliterated += ch;
    }
  }
  const collapsed = transliterated
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_FILENAME_SLUG_LENGTH)
    .replace(/^-+|-+$/g, '');
  const slug = collapsed.length > 0 ? collapsed : 'crystal';
  return `mendeleevcrystal-${slug}-${suffix}.${ext}`;
}

/**
 * Собирает массив записей легенды цветов для всех активных (`visible === true`) простых форм кристалла.
 *
 * Форматирование символов `{hkl}` / `{hkil}` выполняется через структурированный разбор
 * `buildStructuredMillerLabel` из слоя `viewer` с поддержкой режимов `'overline'` и `'minus'`.
 *
 * @param forms Полный список простых кристаллографических форм.
 * @param crystalSystem Активная кристаллографическая сингония.
 * @param useBravaisMillerLabels Использовать ли четырёхиндексные символы Бравэ — Миллера `{hkil}` для `trigonal` / `hexagonal`.
 * @param formMultiplicityMap Словарь `formId -> кратность простой формы`.
 * @param degenerateFormIds Список `formId` видимых форм, полностью поглощённых на 3D-многограннике.
 * @param negativeStyle Стиль отображения отрицательных индексов (по умолчанию `'overline'`).
 * @returns Неизменяемый массив записей легенды `ExportLegendEntry`.
 */
export function buildLegendEntries(
  forms: readonly SimpleFormInput[],
  crystalSystem: CrystalSystem,
  useBravaisMillerLabels: boolean,
  formMultiplicityMap: Readonly<Record<string, number>>,
  degenerateFormIds: readonly string[],
  negativeStyle: NegativeIndexStyle = 'overline',
): readonly ExportLegendEntry[] {
  const degenerateSet = new Set<string>(degenerateFormIds);
  const entries: ExportLegendEntry[] = [];
  for (const form of forms) {
    if (!form.visible) {
      continue;
    }
    const structuredLabel = buildStructuredMillerLabel(
      form.hkl,
      crystalSystem,
      useBravaisMillerLabels,
      'form',
      negativeStyle,
    );
    entries.push({
      id: form.id,
      symbol: structuredLabel.plainText,
      color: form.color,
      distance: form.distance,
      multiplicity: formMultiplicityMap[form.id] ?? 0,
      isAbsorbed: degenerateSet.has(form.id),
      structuredLabel,
      negativeStyle,
    });
  }
  return entries;
}

/**
 * Генерирует полностью автономный валидный XML/SVG-документ отчёта стереопроекции с шапкой,
 * легендой простых форм, символами полусфер и блоком метрики многогранника.
 *
 * @param innerStereoMarkup Внутренняя SVG-разметка круга стереограммы (в координатах `viewBox="-250 -250 500 500"`).
 * @param metadata Кристаллографические и топологические метаданные кристалла.
 * @param legendEntries Список видимых простых форм для легенды цветов.
 * @returns Строка автономного SVG-документа, готового к сохранению или растеризации.
 */
export function composeStandaloneReportSvg(
  innerStereoMarkup: string,
  metadata: ExportMetadata,
  legendEntries: readonly ExportLegendEntry[],
): string {
  const height = computeStandaloneSvgHeight(legendEntries.length);
  const safeTitle = escapeXml(
    metadata.title.trim().length > 0 ? metadata.title.trim() : 'Кристалл',
  );
  const safeSymmetry = escapeXml(metadata.symmetryLabel);
  const safeCell = escapeXml(formatCellSummary(metadata.cell));
  const statusText = metadata.isClosed ? 'Замкнут' : 'Открытая форма';
  const statusBg = metadata.isClosed ? '#ecfdf5' : '#fffbeb';
  const statusBorder = metadata.isClosed ? '#a7f3d0' : '#fcd34d';
  const statusFg = metadata.isClosed ? '#065f46' : '#92400e';
  const statusWidth = metadata.isClosed ? 96 : 132;
  const statusX = STANDALONE_SVG_WIDTH - 24 - statusWidth;
  const rightPanelHeight = height - 92 - 24;
  const legendStartY = 148;
  const legendRowsMarkup: string[] = [];
  if (legendEntries.length === 0) {
    legendRowsMarkup.push(
      `<text x="608" y="${legendStartY}" font-size="12" fill="#64748b">Нет активных простых форм</text>`,
    );
  } else {
    legendEntries.forEach((entry, index) => {
      const rowY = legendStartY + index * STANDALONE_SVG_LEGEND_ROW_STEP;
      const safeColor = escapeXml(entry.color);
      const symbolMarkup = renderLegendSymbolSvg(entry);
      const distStr = escapeXml(formatCleanDecimal(entry.distance, 4));
      const symbolColor = entry.isAbsorbed ? '#64748b' : '#0f172a';
      const absorbedNote = entry.isAbsorbed
        ? `<tspan font-family="${SANS_FONT_STACK}" font-size="10.5" font-weight="600" fill="#b45309"> (поглощена)</tspan>`
        : '';
      legendRowsMarkup.push(
        `<g>` +
          `<circle cx="615" cy="${rowY - 4}" r="5.5" fill="${safeColor}" stroke="#0f172a" stroke-opacity="0.2" stroke-width="1" />` +
          `<text x="628" y="${rowY}" font-family="${MONO_FONT_STACK}" font-size="12.5" font-weight="700" fill="${symbolColor}">${symbolMarkup}${absorbedNote}</text>` +
          `<text x="860" y="${rowY}" text-anchor="end" font-family="${MONO_FONT_STACK}" font-size="11.5" font-weight="500" fill="#334155">D = ${distStr} · ×${entry.multiplicity}</text>` +
          `</g>`,
      );
    });
  }
  const effectiveRowCount = Math.max(legendEntries.length, 1);
  const metricsDividerY =
    134 + effectiveRowCount * STANDALONE_SVG_LEGEND_ROW_STEP + 6;
  const metricsHeadingY = metricsDividerY + 22;
  const metricsVefY = metricsHeadingY + 20;
  const metricsVolY = metricsVefY + 19;
  const metricsAreaY = metricsVolY + 18;
  const footerBrandY = height - 34;
  const volumeText = escapeXml(
    formatMetricValue(metadata.isClosed, metadata.volume),
  );
  const areaText = escapeXml(
    formatMetricValue(metadata.isClosed, metadata.surfaceArea),
  );
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${STANDALONE_SVG_WIDTH}" height="${height}" viewBox="0 0 ${STANDALONE_SVG_WIDTH} ${height}" font-family="${SANS_FONT_STACK}">`,
    `  <rect x="0" y="0" width="${STANDALONE_SVG_WIDTH}" height="${height}" fill="#ffffff" />`,
    `  <rect x="0" y="0" width="${STANDALONE_SVG_WIDTH}" height="76" fill="#f8fafc" />`,
    `  <line x1="0" y1="76" x2="${STANDALONE_SVG_WIDTH}" y2="76" stroke="#e2e8f0" stroke-width="1" />`,
    `  <text x="24" y="26" font-size="17" font-weight="700" fill="#0f172a">${safeTitle}</text>`,
    `  <text x="24" y="46" font-size="12" font-weight="600" fill="#334155">${safeSymmetry}</text>`,
    `  <text x="24" y="64" font-family="${MONO_FONT_STACK}" font-size="11.5" fill="#475569">${safeCell}</text>`,
    `  <rect x="${statusX}" y="16" width="${statusWidth}" height="26" rx="6" fill="${statusBg}" stroke="${statusBorder}" stroke-width="1" />`,
    `  <text x="${statusX + statusWidth / 2}" y="33" text-anchor="middle" font-size="11.5" font-weight="700" fill="${statusFg}">${statusText}</text>`,
    `  <rect x="24" y="92" width="540" height="540" fill="#ffffff" />`,
    `  <svg x="24" y="92" width="540" height="540" viewBox="-250 -250 500 500">${innerStereoMarkup}</svg>`,
    `  <rect x="24" y="92" width="540" height="540" fill="none" stroke="#e2e8f0" stroke-width="1" />`,
    `  <text x="294" y="656" text-anchor="middle" font-size="12" font-weight="500" fill="#475569">${escapeXml(HEMISPHERE_LEGEND_CAPTION)}</text>`,
    `  <rect x="592" y="92" width="284" height="${rightPanelHeight}" rx="8" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1" />`,
    `  <text x="608" y="118" font-size="14" font-weight="700" fill="#0f172a">Простые формы</text>`,
    `  <line x1="608" y1="128" x2="860" y2="128" stroke="#e2e8f0" stroke-width="1" />`,
    `  ${legendRowsMarkup.join('\n  ')}`,
    `  <line x1="608" y1="${metricsDividerY}" x2="860" y2="${metricsDividerY}" stroke="#e2e8f0" stroke-width="1" />`,
    `  <text x="608" y="${metricsHeadingY}" font-size="12" font-weight="700" fill="#334155">Метрика многогранника</text>`,
    `  <text x="608" y="${metricsVefY}" font-family="${MONO_FONT_STACK}" font-size="12" font-weight="600" fill="#0f172a">V = ${metadata.vertexCount} · E = ${metadata.edgeCount} · F = ${metadata.faceCount}</text>`,
    `  <text x="608" y="${metricsVolY}" font-family="${MONO_FONT_STACK}" font-size="11.5" fill="#475569">Объём V: ${volumeText}</text>`,
    `  <text x="608" y="${metricsAreaY}" font-family="${MONO_FONT_STACK}" font-size="11.5" fill="#475569">Площадь S: ${areaText}</text>`,
    `  <text x="860" y="${footerBrandY}" text-anchor="end" font-size="11" font-weight="600" fill="#94a3b8">MendeleevCrystal</text>`,
    `</svg>`,
  ].join('\n');
}

/**
 * Безопасно сериализует все дочерние узлы живого DOM-элемента `<svg>` в валидную XML-строку
 * через `XMLSerializer` (исключает незакрытые теги при переносе в автономный SVG).
 *
 * @param svgEl Исходный DOM-элемент `<svg>` гномостереографической проекции.
 * @returns Строка сериализованной внутренней XML-разметки.
 */
export function serializeSvgInnerMarkup(svgEl: SVGSVGElement): string {
  const serializer = new XMLSerializer();
  const parts: string[] = [];
  for (const child of Array.from(svgEl.childNodes)) {
    parts.push(serializer.serializeToString(child));
  }
  return parts.join('');
}

/**
 * Инициирует скачивание бинарного или текстового `Blob` в браузере через временный `ObjectURL`.
 *
 * @param blob Готовый объект `Blob` (SVG или PNG).
 * @param filename Целевое имя скачиваемого файла.
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, OBJECT_URL_REVOKE_DELAY_MS);
}

/**
 * Создаёт offscreen-элемент `<canvas>` заданного размера и возвращает его 2D-контекст.
 */
function createOffscreenCanvas2D(
  width: number,
  height: number,
): {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error(
      'Не удалось получить 2D-контекст Canvas для формирования PNG-отчёта.',
    );
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

/**
 * Асинхронно кодирует содержимое `<canvas>` в бинарный `Blob` формата `image/png`.
 */
function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob !== null) {
        resolve(blob);
      } else {
        reject(
          new Error('Не удалось закодировать холст Canvas в формат PNG.'),
        );
      }
    }, 'image/png');
  });
}

/**
 * Загружает XML-строку автономного SVG в объект `HTMLImageElement` для растеризации на `<canvas>`.
 */
function rasterizeSvgToImage(svgMarkup: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const svgBlob = new Blob([svgMarkup], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const objectUrl = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          'Ошибка загрузки векторной SVG-разметки при растеризации в PNG.',
        ),
      );
    };
    img.src = objectUrl;
  });
}

/**
 * Формирует скруглённый прямоугольный контур на Canvas 2D (совместимо со всеми браузерами).
 */
function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Рисует залитую и обведённую карточку со скруглёнными углами на Canvas 2D.
 */
function drawCardBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fillStyle: string,
  strokeStyle: string,
): void {
  traceRoundedRect(ctx, x, y, width, height, radius);
  ctx.fillStyle = fillStyle;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = strokeStyle;
  ctx.stroke();
}

/**
 * Вписывает исходное изображение или холст в целевой прямоугольник с сохранением пропорций (`object-contain`).
 */
function drawImageContained(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement | HTMLImageElement,
  sourceWidth: number,
  sourceHeight: number,
  boxX: number,
  boxY: number,
  boxWidth: number,
  boxHeight: number,
): void {
  if (
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    boxWidth <= 0 ||
    boxHeight <= 0
  ) {
    return;
  }
  const scale = Math.min(boxWidth / sourceWidth, boxHeight / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  const drawX = boxX + (boxWidth - drawWidth) / 2;
  const drawY = boxY + (boxHeight - drawHeight) / 2;
  ctx.drawImage(source, drawX, drawY, drawWidth, drawHeight);
}

/**
 * Отрисовывает унифицированную верхнюю шапку PNG-отчёта (`y = 0..116`) с названием, симметрией, ячейкой и статусом.
 */
function drawReportCanvasHeader(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  metadata: ExportMetadata,
): void {
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, canvasWidth, 116);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, 116);
  ctx.lineTo(canvasWidth, 116);
  ctx.stroke();
  const displayTitle =
    metadata.title.trim().length > 0 ? metadata.title.trim() : 'Кристалл';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 26px ${SANS_FONT_STACK}`;
  ctx.fillText(truncateText(displayTitle, 64), 40, 40);
  ctx.fillStyle = '#334155';
  ctx.font = `600 17px ${SANS_FONT_STACK}`;
  ctx.fillText(truncateText(metadata.symmetryLabel, 96), 40, 70);
  ctx.fillStyle = '#475569';
  ctx.font = `500 15px ${MONO_FONT_STACK}`;
  ctx.fillText(formatCellSummary(metadata.cell), 40, 98);
  const badgeText = metadata.isClosed ? 'Замкнут' : 'Открытая форма';
  const badgeWidth = metadata.isClosed ? 132 : 182;
  const badgeHeight = 36;
  const badgeX = canvasWidth - 40 - badgeWidth;
  const badgeY = 24;
  drawCardBox(
    ctx,
    badgeX,
    badgeY,
    badgeWidth,
    badgeHeight,
    8,
    metadata.isClosed ? '#ecfdf5' : '#fffbeb',
    metadata.isClosed ? '#a7f3d0' : '#fcd34d',
  );
  ctx.fillStyle = metadata.isClosed ? '#065f46' : '#92400e';
  ctx.font = `700 15px ${SANS_FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, badgeX + badgeWidth / 2, badgeY + badgeHeight / 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/**
 * Рисует одну запись легенды простой формы (цветной кружок, `{hkl}`, пометка поглощения, `D` и кратность) на Canvas 2D.
 */
function drawCanvasLegendRow(
  ctx: CanvasRenderingContext2D,
  entry: ExportLegendEntry,
  leftX: number,
  rightX: number,
  centerY: number,
  compact: boolean,
): void {
  const dotRadius = compact ? 6.5 : 7.5;
  ctx.beginPath();
  ctx.arc(leftX + dotRadius, centerY, dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = entry.color;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.stroke();

  const textX = leftX + dotRadius * 2 + 10;
  const symbolFontSize = compact ? 14 : 16;
  const symbolWidth = drawCanvasMillerSymbol(
    ctx,
    entry,
    textX,
    centerY,
    symbolFontSize,
  );

  if (entry.isAbsorbed) {
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `600 ${compact ? 12 : 13}px ${SANS_FONT_STACK}`;
    ctx.fillStyle = '#b45309';
    ctx.fillText(
      compact ? ' (погл.)' : ' (поглощена)',
      textX + symbolWidth + 2,
      centerY,
    );
  }

  const metaStr = `D = ${formatCleanDecimal(entry.distance, 4)} · ×${entry.multiplicity}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = `500 ${compact ? 13 : 14.5}px ${MONO_FONT_STACK}`;
  ctx.fillStyle = '#334155';
  ctx.fillText(metaStr, rightX, centerY);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

/**
 * Экспортирует гномостереографическую проекцию в виде автономного векторного SVG-отчёта
 * с шапкой кристалла, легендой цветов простых форм и метрикой многогранника.
 *
 * @param svgEl Живой DOM-элемент `<svg>` компонента `StereoProjection`.
 * @param metadata Кристаллографические и геометрические метаданные кристалла.
 * @param legendEntries Список видимых простых форм для легенды цветов.
 */
export function exportStereoSvg(
  svgEl: SVGSVGElement,
  metadata: ExportMetadata,
  legendEntries: readonly ExportLegendEntry[],
): void {
  const innerMarkup = serializeSvgInnerMarkup(svgEl);
  const standaloneSvg = composeStandaloneReportSvg(
    innerMarkup,
    metadata,
    legendEntries,
  );
  const blob = new Blob([standaloneSvg], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const filename = buildExportFilename(metadata.title, 'stereo', 'svg');
  triggerBlobDownload(blob, filename);
}

/**
 * Растеризует автономный SVG-отчёт стереопроекции в 2× разрешении (`1800px` по ширине)
 * на offscreen `<canvas>` и скачивает готовый PNG-файл.
 *
 * @param svgEl Живой DOM-элемент `<svg>` компонента `StereoProjection`.
 * @param metadata Кристаллографические и геометрические метаданные кристалла.
 * @param legendEntries Список видимых простых форм для легенды цветов.
 */
export async function exportStereoPng(
  svgEl: SVGSVGElement,
  metadata: ExportMetadata,
  legendEntries: readonly ExportLegendEntry[],
): Promise<void> {
  const innerMarkup = serializeSvgInnerMarkup(svgEl);
  const standaloneSvg = composeStandaloneReportSvg(
    innerMarkup,
    metadata,
    legendEntries,
  );
  const svgHeight = computeStandaloneSvgHeight(legendEntries.length);
  const targetWidth = STANDALONE_SVG_WIDTH * STEREO_PNG_RASTER_SCALE;
  const targetHeight = svgHeight * STEREO_PNG_RASTER_SCALE;
  const img = await rasterizeSvgToImage(standaloneSvg);
  const { canvas, ctx } = createOffscreenCanvas2D(targetWidth, targetHeight);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
  const pngBlob = await canvasToPngBlob(canvas);
  const filename = buildExportFilename(metadata.title, 'stereo', 'png');
  triggerBlobDownload(pngBlob, filename);
}

/**
 * Формирует и скачивает публикационный PNG-снимок 3D-полиэдра Вульфа (`1600 × 1060`, белый фон)
 * с шапкой кристалла, сохранением пропорций 3D-сцены (`object-contain`), легендой простых форм и метрикой.
 *
 * @param canvasEl Живой WebGL `<canvas>` компонента `CrystalCanvas` (`preserveDrawingBuffer: true`).
 * @param metadata Кристаллографические и геометрические метаданные кристалла.
 * @param legendEntries Список видимых простых форм для легенды цветов.
 */
export async function exportCrystal3DPng(
  canvasEl: HTMLCanvasElement,
  metadata: ExportMetadata,
  legendEntries: readonly ExportLegendEntry[],
): Promise<void> {
  const { canvas, ctx } = createOffscreenCanvas2D(
    EXPORT_3D_CANVAS_WIDTH,
    EXPORT_3D_CANVAS_HEIGHT,
  );
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, EXPORT_3D_CANVAS_WIDTH, EXPORT_3D_CANVAS_HEIGHT);
  drawReportCanvasHeader(ctx, EXPORT_3D_CANVAS_WIDTH, metadata);
  // Левая карточка: 3D-полиэдр Вульфа (x = 40, y = 140, w = 1020, h = 880)
  const viewX = 40;
  const viewY = 140;
  const viewW = 1020;
  const viewH = 880;
  drawCardBox(ctx, viewX, viewY, viewW, viewH, 12, '#f8fafc', '#e2e8f0');
  drawImageContained(
    ctx,
    canvasEl,
    canvasEl.width,
    canvasEl.height,
    viewX + 20,
    viewY + 20,
    viewW - 40,
    viewH - 56,
  );
  ctx.fillStyle = '#64748b';
  ctx.font = `600 14px ${SANS_FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.fillText('3D-полиэдр Вульфа', viewX + 20, viewY + viewH - 18);
  // Правая карточка: легенда простых форм и метрика (x = 1084, y = 140, w = 476, h = 880)
  const sideX = 1084;
  const sideY = 140;
  const sideW = 476;
  const sideH = 880;
  drawCardBox(ctx, sideX, sideY, sideW, sideH, 12, '#f8fafc', '#e2e8f0');
  const innerLeft = sideX + 24;
  const innerRight = sideX + sideW - 24;
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 20px ${SANS_FONT_STACK}`;
  ctx.fillText('Простые формы', innerLeft, sideY + 38);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerLeft, sideY + 54);
  ctx.lineTo(innerRight, sideY + 54);
  ctx.stroke();
  const listTopY = sideY + 82;
  const listMaxHeight = 590;
  const maxDisplayedRows = 22;
  const visibleSlice = legendEntries.slice(0, maxDisplayedRows);
  const hiddenCount = legendEntries.length - visibleSlice.length;
  if (visibleSlice.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = `500 15px ${SANS_FONT_STACK}`;
    ctx.fillText('Нет активных простых форм', innerLeft, listTopY);
  } else {
    const rowPitch = Math.min(
      34,
      Math.max(25, Math.floor(listMaxHeight / visibleSlice.length)),
    );
    const useCompactRow = visibleSlice.length > 16;
    visibleSlice.forEach((entry, idx) => {
      drawCanvasLegendRow(
        ctx,
        entry,
        innerLeft,
        innerRight,
        listTopY + idx * rowPitch,
        useCompactRow,
      );
    });
    if (hiddenCount > 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = `500 13px ${SANS_FONT_STACK}`;
      ctx.fillText(
        `… и ещё форм: ${hiddenCount}`,
        innerLeft,
        listTopY + visibleSlice.length * rowPitch,
      );
    }
  }
  // Блок метрики внизу правой колонки
  const metricsTopY = sideY + sideH - 186;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerLeft, metricsTopY);
  ctx.lineTo(innerRight, metricsTopY);
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.font = `700 16px ${SANS_FONT_STACK}`;
  ctx.fillText('Метрика многогранника', innerLeft, metricsTopY + 30);
  ctx.fillStyle = '#0f172a';
  ctx.font = `600 16px ${MONO_FONT_STACK}`;
  ctx.fillText(
    `V = ${metadata.vertexCount}  ·  E = ${metadata.edgeCount}  ·  F = ${metadata.faceCount}`,
    innerLeft,
    metricsTopY + 60,
  );
  const volStr = formatMetricValue(metadata.isClosed, metadata.volume);
  const areaStr = formatMetricValue(metadata.isClosed, metadata.surfaceArea);
  ctx.fillStyle = '#475569';
  ctx.font = `500 15px ${MONO_FONT_STACK}`;
  ctx.fillText(`Объём V:   ${volStr}`, innerLeft, metricsTopY + 90);
  ctx.fillText(`Площадь S: ${areaStr}`, innerLeft, metricsTopY + 116);
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 14px ${SANS_FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.fillText('MendeleevCrystal', innerRight, sideY + sideH - 18);
  ctx.textAlign = 'left';
  const pngBlob = await canvasToPngBlob(canvas);
  const filename = buildExportFilename(metadata.title, '3d', 'png');
  triggerBlobDownload(pngBlob, filename);
}

/**
 * Собирает и скачивает единый публикационный лист отчёта (`1920 × 1160`, белый фон),
 * объединяющий шапку кристалла, 3D-полиэдр Вульфа слева, гномостереографическую проекцию справа,
 * а снизу — многоколоночную легенду простых форм, символы полусфер и метрику многогранника.
 *
 * @param canvasEl Живой WebGL `<canvas>` компонента `CrystalCanvas`.
 * @param svgEl Живой DOM-элемент `<svg>` компонента `StereoProjection`.
 * @param metadata Кристаллографические и геометрические метаданные кристалла.
 * @param legendEntries Список видимых простых форм для легенды цветов.
 */
export async function exportCombinedReportPng(
  canvasEl: HTMLCanvasElement,
  svgEl: SVGSVGElement,
  metadata: ExportMetadata,
  legendEntries: readonly ExportLegendEntry[],
): Promise<void> {
  const pureStereoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-250 -250 500 500" width="900" height="900" font-family="${SANS_FONT_STACK}">${serializeSvgInnerMarkup(svgEl)}</svg>`;
  const stereoImage = await rasterizeSvgToImage(pureStereoSvg);
  const { canvas, ctx } = createOffscreenCanvas2D(
    COMBINED_REPORT_WIDTH,
    COMBINED_REPORT_HEIGHT,
  );
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, COMBINED_REPORT_WIDTH, COMBINED_REPORT_HEIGHT);
  drawReportCanvasHeader(ctx, COMBINED_REPORT_WIDTH, metadata);
  // 1. Левая карточка — 3D-полиэдр Вульфа (x = 40, y = 136, w = 908, h = 720)
  const leftCardX = 40;
  const cardsY = 136;
  const cardW = 908;
  const cardH = 720;
  drawCardBox(ctx, leftCardX, cardsY, cardW, cardH, 12, '#f8fafc', '#e2e8f0');
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 17px ${SANS_FONT_STACK}`;
  ctx.fillText('3D-полиэдр Вульфа', leftCardX + 20, cardsY + 30);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(leftCardX, cardsY + 44);
  ctx.lineTo(leftCardX + cardW, cardsY + 44);
  ctx.stroke();
  drawImageContained(
    ctx,
    canvasEl,
    canvasEl.width,
    canvasEl.height,
    leftCardX + 18,
    cardsY + 56,
    cardW - 36,
    cardH - 72,
  );
  // 2. Правая карточка — Гномостереографическая проекция (x = 972, y = 136, w = 908, h = 720)
  const rightCardX = 972;
  drawCardBox(ctx, rightCardX, cardsY, cardW, cardH, 12, '#ffffff', '#e2e8f0');
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 17px ${SANS_FONT_STACK}`;
  ctx.fillText('Гномостереографическая проекция', rightCardX + 20, cardsY + 30);
  ctx.fillStyle = '#64748b';
  ctx.font = `500 13.5px ${MONO_FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.fillText(
    '+Z в центре · +Y вправо · +X вниз',
    rightCardX + cardW - 20,
    cardsY + 30,
  );
  ctx.textAlign = 'left';
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rightCardX, cardsY + 44);
  ctx.lineTo(rightCardX + cardW, cardsY + 44);
  ctx.stroke();
  drawImageContained(
    ctx,
    stereoImage,
    900,
    900,
    rightCardX + 18,
    cardsY + 52,
    cardW - 36,
    cardH - 64,
  );
  // 3. Нижняя панель — Многоколоночная легенда форм + символы полусфер + метрика
  const footerX = 40;
  const footerY = 876;
  const footerW = 1840;
  const footerH = 252;
  drawCardBox(
    ctx,
    footerX,
    footerY,
    footerW,
    footerH,
    12,
    '#f8fafc',
    '#e2e8f0',
  );
  const legendZoneLeft = footerX + 24;
  const legendZoneRight = 1344;
  const legendZoneWidth = legendZoneRight - legendZoneLeft;
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 17px ${SANS_FONT_STACK}`;
  ctx.fillText('Простые формы кристалла', legendZoneLeft, footerY + 32);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(legendZoneLeft, footerY + 46);
  ctx.lineTo(legendZoneRight, footerY + 46);
  ctx.stroke();
  if (legendEntries.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = `500 15px ${SANS_FONT_STACK}`;
    ctx.fillText('Нет активных простых форм', legendZoneLeft, footerY + 80);
  } else {
    const columnCount = legendEntries.length > 15 ? 4 : 3;
    const maxRowsPerCol = 6;
    const maxTotalItems = columnCount * maxRowsPerCol;
    const displayedEntries = legendEntries.slice(0, maxTotalItems);
    const colGap = 24;
    const colWidth =
      (legendZoneWidth - colGap * (columnCount - 1)) / columnCount;
    const rowStartY = footerY + 72;
    const rowStepY = 30;
    displayedEntries.forEach((entry, index) => {
      const colIdx = Math.floor(index / maxRowsPerCol);
      const rowIdx = index % maxRowsPerCol;
      const cellLeft = legendZoneLeft + colIdx * (colWidth + colGap);
      const cellRight = cellLeft + colWidth;
      const centerY = rowStartY + rowIdx * rowStepY;
      drawCanvasLegendRow(ctx, entry, cellLeft, cellRight, centerY, true);
    });
  }
  // Вертикальный разделитель между легендой форм и блоком полусфер/метрики
  const dividerX = 1368;
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(dividerX, footerY + 20);
  ctx.lineTo(dividerX, footerY + footerH - 20);
  ctx.stroke();
  const metaLeft = dividerX + 24;
  const metaRight = footerX + footerW - 24;
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 16px ${SANS_FONT_STACK}`;
  ctx.fillText('Символы полусфер', metaLeft, footerY + 32);
  ctx.fillStyle = '#334155';
  ctx.font = `500 14.5px ${SANS_FONT_STACK}`;
  ctx.fillText(HEMISPHERE_LEGEND_CAPTION, metaLeft, footerY + 60);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(metaLeft, footerY + 80);
  ctx.lineTo(metaRight, footerY + 80);
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 16px ${SANS_FONT_STACK}`;
  ctx.fillText('Метрика многогранника', metaLeft, footerY + 108);
  ctx.fillStyle = '#0f172a';
  ctx.font = `600 15.5px ${MONO_FONT_STACK}`;
  ctx.fillText(
    `V = ${metadata.vertexCount}  ·  E = ${metadata.edgeCount}  ·  F = ${metadata.faceCount}`,
    metaLeft,
    footerY + 138,
  );
  const volStr = formatMetricValue(metadata.isClosed, metadata.volume);
  const areaStr = formatMetricValue(metadata.isClosed, metadata.surfaceArea);
  ctx.fillStyle = '#475569';
  ctx.font = `500 14.5px ${MONO_FONT_STACK}`;
  ctx.fillText(
    `Объём V: ${volStr}   ·   Площадь S: ${areaStr}`,
    metaLeft,
    footerY + 168,
  );
  ctx.fillStyle = '#94a3b8';
  ctx.font = `600 13.5px ${SANS_FONT_STACK}`;
  ctx.textAlign = 'right';
  ctx.fillText('MendeleevCrystal', metaRight, footerY + footerH - 18);
  ctx.textAlign = 'left';
  const pngBlob = await canvasToPngBlob(canvas);
  const filename = buildExportFilename(metadata.title, 'report', 'png');
  triggerBlobDownload(pngBlob, filename);
}