import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');
const INPUT_HTML_PATH = path.join(DIST_DIR, 'index.html');
const OUTPUT_HTML_PATH = path.join(DIST_DIR, 'MendeleevCrystal-Local.html');

/** Встроенный векторный значок кристалла для автономной сборки без сетевых запросов. */
const INLINE_FAVICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
  '<rect width="32" height="32" rx="7" fill="#2563eb"/>' +
  '<polygon points="16,4 26,10 26,22 16,28 6,22 6,10" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linejoin="round"/>' +
  '<polyline points="6,10 16,16 26,10" fill="none" stroke="#bfdbfe" stroke-width="1.8" stroke-linejoin="round"/>' +
  '<line x1="16" y1="16" x2="16" y2="28" stroke="#bfdbfe" stroke-width="1.8"/>' +
  '</svg>';

const INLINE_FAVICON_DATA_URI = `data:image/svg+xml,${encodeURIComponent(INLINE_FAVICON_SVG)}`;

/**
 * Извлекает значение HTML-атрибута из строки открывающего тега (без учёта регистра).
 *
 * @param {string} tag Полная строка открывающего HTML-тега.
 * @param {string} attrName Имя искомого атрибута (`href`, `src`, `rel` и т.д.).
 * @returns {string | null} Значение атрибута либо `null`, если атрибут отсутствует.
 */
function getHtmlAttribute(tag, attrName) {
  const attrRegex = new RegExp(
    `\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`,
    'i',
  );
  const match = attrRegex.exec(tag);
  if (match === null) {
    return null;
  }
  return match[1] ?? match[2] ?? match[3] ?? null;
}

/**
 * Разрешает относительный или префиксный (`base: '/MendeleevCrystal/'`) путь ресурса
 * к реальному файлу строго внутри каталога `distDir`.
 *
 * @param {string} distDir Абсолютный путь к каталогу сборки `dist/`.
 * @param {string} rawHref Исходное значение `href` или `src` из `dist/index.html`.
 * @returns {string} Безопасный абсолютный путь к существующему файлу внутри `distDir`.
 */
function resolveDistAsset(distDir, rawHref) {
  const resolvedDistDir = path.resolve(distDir);
  const withoutQueryOrHash = rawHref.split(/[?#]/, 1)[0].trim();
  const normalized = withoutQueryOrHash.replace(/^(?:\.\/|\/)+/, '');

  if (normalized.length === 0) {
    throw new Error(`Пустой путь ассета в dist/index.html: "${rawHref}".`);
  }

  const candidates = [normalized];
  const firstSlashIndex = normalized.indexOf('/');
  if (firstSlashIndex !== -1 && firstSlashIndex + 1 < normalized.length) {
    candidates.push(normalized.slice(firstSlashIndex + 1));
  }

  for (const relativeCandidate of candidates) {
    const candidatePath = path.resolve(resolvedDistDir, relativeCandidate);
    const relativeToDist = path.relative(resolvedDistDir, candidatePath);
    const isInsideDist =
      relativeToDist.length > 0 &&
      !relativeToDist.startsWith('..') &&
      !path.isAbsolute(relativeToDist);

    if (
      isInsideDist &&
      fs.existsSync(candidatePath) &&
      fs.statSync(candidatePath).isFile()
    ) {
      return candidatePath;
    }
  }

  throw new Error(
    `Не удалось найти файл ассета "${rawHref}" внутри каталога сборки "${resolvedDistDir}".`,
  );
}

/**
 * Собирает полностью автономный однофайловый HTML-артефакт `dist/MendeleevCrystal-Local.html`
 * из результатов `vite build`.
 */
function buildStandaloneHtml() {
  if (!fs.existsSync(INPUT_HTML_PATH)) {
    throw new Error(
      `Файл "${INPUT_HTML_PATH}" не найден. Сначала выполните сборку Vite (vite build).`,
    );
  }

  let html = fs.readFileSync(INPUT_HTML_PATH, 'utf8');
  const inlinedStyles = [];
  const inlinedScripts = [];

  // 1. Инлайнинг CSS-таблиц, удаление modulepreload и замена favicon на data-URI SVG
  html = html.replace(/<link\b[^>]*>/gi, (linkTag) => {
    const relRaw = getHtmlAttribute(linkTag, 'rel');
    if (relRaw === null) {
      return linkTag;
    }
    const relTokens = relRaw.toLowerCase().split(/\s+/).filter(Boolean);

    if (relTokens.includes('stylesheet')) {
      const href = getHtmlAttribute(linkTag, 'href');
      if (href === null) {
        throw new Error(
          `Найден тег <link rel="stylesheet"> без атрибута href: ${linkTag}`,
        );
      }
      const cssPath = resolveDistAsset(DIST_DIR, href);
      const cssContent = fs
        .readFileSync(cssPath, 'utf8')
        .replace(/<\/style/gi, '<\\/style');
      inlinedStyles.push(cssContent);
      return '';
    }

    if (relTokens.includes('modulepreload')) {
      return '';
    }

    if (relTokens.includes('icon')) {
      return `<link rel="icon" type="image/svg+xml" href="${INLINE_FAVICON_DATA_URI}" />`;
    }

    return linkTag;
  });

  // 2. Инлайнинг внешних JS-бандлов
  html = html.replace(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi,
    (fullTag, attrs) => {
      const src = getHtmlAttribute(`<script${attrs}>`, 'src');
      if (src === null) {
        return fullTag;
      }
      const jsPath = resolveDistAsset(DIST_DIR, src);
      const jsContent = fs
        .readFileSync(jsPath, 'utf8')
        .replace(/<\/script/gi, '<\\/script');
      inlinedScripts.push(jsContent);
      return '';
    },
  );

  // 3. Проверка наличия собранных стилей, скриптов и целевых якорей HTML
  if (inlinedStyles.length === 0) {
    throw new Error(
      'Не найден ни один CSS-файл (<link rel="stylesheet">) для встраивания в автономный HTML.',
    );
  }
  if (inlinedScripts.length === 0) {
    throw new Error(
      'Не найден ни один JS-бандл (<script src="...">) для встраивания в автономный HTML.',
    );
  }
  if (!/<\/head>/i.test(html)) {
    throw new Error('В dist/index.html отсутствует закрывающий тег </head>.');
  }
  if (!/<\/body>/i.test(html)) {
    throw new Error('В dist/index.html отсутствует закрывающий тег </body>.');
  }

  // 4. Безопасная вставка инлайновых стилей и скриптов через callback-функции (защита от $&, $$, $')
  const styleBlock = `<style>\n${inlinedStyles.join('\n')}\n</style>`;
  const scriptBlock = [
    '<script>window.__MENDELEEV_STANDALONE__ = true;</script>',
    '<script type="module">',
    inlinedScripts.join('\n'),
    '</script>',
  ].join('\n');

  html = html.replace(/<\/head>/i, (closingHead) => `${styleBlock}\n${closingHead}`);
  html = html.replace(/<\/body>/i, (closingBody) => `${scriptBlock}\n${closingBody}`);

  // 5. Итоговая валидация: отсутствие оставшихся внешних скриптов и таблиц стилей в DOM-оболочке
  const htmlSkeleton = html
    .replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, '<script$1></script>')
    .replace(/<style\b([^>]*)>[\s\S]*?<\/style>/gi, '<style$1></style>');

  if (/<script\b[^>]*\bsrc\s*=/i.test(htmlSkeleton)) {
    throw new Error(
      'Валидация провалена: в итоговом HTML остались внешние теги <script src="...">.',
    );
  }
  if (/<link\b[^>]*\brel\s*=\s*["']?[^"'>]*\bstylesheet\b/i.test(htmlSkeleton)) {
    throw new Error(
      'Валидация провалена: в итоговом HTML остались внешние теги <link rel="stylesheet">.',
    );
  }

  fs.writeFileSync(OUTPUT_HTML_PATH, html, 'utf8');

  const fileSizeKb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
  const relativeOutputPath = path.relative(REPO_ROOT, OUTPUT_HTML_PATH);
  console.log(
    `[build-local] Собрана автономная версия: ${relativeOutputPath} (${fileSizeKb} КБ; CSS: ${inlinedStyles.length}, JS: ${inlinedScripts.length})`,
  );
}

buildStandaloneHtml();