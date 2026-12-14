import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const MAX_BYTES = 100 * 1024; // Жёсткий лимит: 100 КБ (102 400 байт)
const BANNER_RESERVE_BYTES = 160; // Запас под UTF-8 заголовок части
const OUTPUT_FILE = 'task_context.md';
const FILE_MARKER = '\n## File: ';

const SCOPES = {
  full: {
    description: 'Весь проект (docs + src + автотесты + Python-оракул)',
    include: null,
    ignore: null,
  },
  app: {
    description: 'Весь рабочий код приложения и docs (без автотестов и оракула)',
    include: null,
    ignore: '**/__tests__/**,**/*.test.ts,**/*.test.tsx,oracle/**',
  },
  core: {
    description: 'Математическое ядро src/core/ + тесты ядра + оракул + docs',
    include:
      'docs/**/*,src/core/**/*,oracle/generate_refs.py,package.json,tsconfig.app.json,typedoc.json',
    ignore: null,
  },
  viewer: {
    description: 'Контур визуализации Этапа 3 (контракт ядра + src/viewer/ + App + docs)',
    include:
      'docs/**/*,src/core/types.ts,src/core/index.ts,src/viewer/**/*,src/App.tsx,src/main.tsx,src/index.css,index.html,package.json,tsconfig.app.json,vite.config.ts',
    ignore: '**/__tests__/**,**/*.test.ts,**/*.test.tsx',
  },
  ui: {
    description: 'Контур интерфейса Этапа 4 (контракт ядра + src/viewer/ + src/ui/ + App + docs)',
    include:
      'docs/**/*,src/core/types.ts,src/core/index.ts,src/viewer/**/*,src/ui/**/*,src/App.tsx,src/main.tsx,src/index.css,index.html,package.json,tsconfig.app.json,vite.config.ts',
    ignore: '**/__tests__/**,**/*.test.ts,**/*.test.tsx',
  },
};

const scopeName = process.argv[2] || 'full';
if (!Object.hasOwn(SCOPES, scopeName)) {
  const available = Object.keys(SCOPES).join(', ');
  console.error(`[pack] Неизвестный профиль "${scopeName}". Доступны: ${available}`);
  process.exit(1);
}

const activeScope = SCOPES[scopeName];

/** Оставляет в списке --include только те пути и директории, которые уже существуют на диске. */
function filterExistingIncludeGlobs(includeCsv) {
  return includeCsv
    .split(',')
    .map((pattern) => pattern.trim())
    .filter((pattern) => {
      if (pattern.length === 0) {
        return false;
      }
      const wildcardIdx = pattern.search(/[*?[{]/);
      if (wildcardIdx === -1) {
        return fs.existsSync(pattern);
      }
      const staticPrefix = pattern.slice(0, wildcardIdx).replace(/\/+$/, '');
      return staticPrefix === '' || fs.existsSync(staticPrefix);
    })
    .join(',');
}

/** Ищет локально установленный CLI-скрипт repomix в node_modules для быстрого запуска без shell. */
function resolveLocalRepomixBin() {
  const pkgPath = 'node_modules/repomix/package.json';
  if (!fs.existsSync(pkgPath)) {
    return null;
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const relBin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.repomix;
  if (typeof relBin !== 'string' || relBin.length === 0) {
    return null;
  }
  const binPath = `node_modules/repomix/${relBin.replace(/^\.\//, '')}`;
  return fs.existsSync(binPath) ? binPath : null;
}

// Удаляем все старые файлы контекста (включая task_context.1..6.md и task_context.part*.md)
for (const file of fs.readdirSync('.')) {
  if (/^task_context(?:\.(?:part)?\d+)?\.md$/.test(file)) {
    fs.rmSync(file, { force: true });
  }
}

function runRepomix(extraArgs = []) {
  const args = [...extraArgs];

  if (activeScope.include) {
    const filteredInclude = filterExistingIncludeGlobs(activeScope.include);
    if (filteredInclude.length > 0) {
      args.push('--include', filteredInclude);
    }
  }

  if (activeScope.ignore) {
    args.push('--ignore', activeScope.ignore);
  }

  const localBin = resolveLocalRepomixBin();
  const res = localBin
    ? spawnSync(process.execPath, [localBin, ...args], { stdio: 'inherit' })
    : spawnSync(
        [
          'npx',
          'repomix',
          ...args.map((arg) =>
            /[,\s"*?[\]{}]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg,
          ),
        ].join(' '),
        { stdio: 'inherit', shell: true },
      );

  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

/** Нормализует CRLF -> LF в собранном файле и возвращает его содержимое и размер в байтах. */
function normalizeOutputLineEndings() {
  const normalized = fs.readFileSync(OUTPUT_FILE, 'utf8').replace(/\r\n/g, '\n');
  fs.writeFileSync(OUTPUT_FILE, normalized, 'utf8');
  return {
    content: normalized,
    bytes: Buffer.byteLength(normalized, 'utf8'),
  };
}

const formatKB = (bytes) => (bytes / 1024).toFixed(1);

// Проход 1: стандартная упаковка + нормализация переводов строк LF
runRepomix();
let { content, bytes: size } = normalizeOutputLineEndings();

// Проход 2: авто-сжатие пустых строк при превышении 100 КБ
if (size > MAX_BYTES) {
  console.log(
    `[pack:${scopeName}] Размер ${formatKB(size)} КБ > 100.0 КБ. Сжимаем пустые строки...`,
  );
  runRepomix(['--remove-empty-lines']);
  ({ content, bytes: size } = normalizeOutputLineEndings());
}

if (size <= MAX_BYTES) {
  const pct = ((size / MAX_BYTES) * 100).toFixed(1);
  console.log(
    `\n[pack:${scopeName}] OK: ${OUTPUT_FILE} — ${formatKB(size)} КБ / 100.0 КБ (${pct}%)`,
  );
  process.exit(0);
}

// Проход 3: плотная First-Fit упаковка по границам файлов (## File:) без разрыва кода (<= 100 КБ)
const filesSectionIdx = content.indexOf('\n# Files\n');
const searchFrom = filesSectionIdx === -1 ? 0 : filesSectionIdx;
const firstFileIdx = content.indexOf(FILE_MARKER, searchFrom);

if (firstFileIdx === -1) {
  console.error(
    `[pack:${scopeName}] Ошибка: файл превышает 100 КБ (${formatKB(size)} КБ) и не может быть разбит по файлам.`,
  );
  process.exit(1);
}

const header = content.slice(0, firstFileIdx);
const rawBlocks = content.slice(firstFileIdx + FILE_MARKER.length).split(FILE_MARKER);
const blocks = rawBlocks.map((body) => `${FILE_MARKER}${body}`);

const SAFE_LIMIT = MAX_BYTES - BANNER_RESERVE_BYTES;
const CONTINUED_HEADER = '# File Summary (Continued)\n# Files\n';
const bins = [header];

for (const block of blocks) {
  let placed = false;
  for (let i = 0; i < bins.length; i += 1) {
    const candidate = bins[i] + block;
    if (Buffer.byteLength(candidate, 'utf8') <= SAFE_LIMIT) {
      bins[i] = candidate;
      placed = true;
      break;
    }
  }

  if (!placed) {
    const nextBin = CONTINUED_HEADER + block;
    if (Buffer.byteLength(nextBin, 'utf8') > SAFE_LIMIT) {
      const fileTitle = block.slice(FILE_MARKER.length).split('\n')[0];
      console.error(
        `[pack:${scopeName}] Ошибка: одиночный файл "${fileTitle}" (${formatKB(Buffer.byteLength(block, 'utf8'))} КБ) превышает лимит 100 КБ.`,
      );
      process.exit(1);
    }
    bins.push(nextBin);
  }
}

const finalParts = bins.filter((part) => part.includes(FILE_MARKER));
fs.rmSync(OUTPUT_FILE, { force: true });

finalParts.forEach((partContent, idx) => {
  const partName = `task_context.part${idx + 1}.md`;
  const banner = `<!-- MendeleevCrystal | Профиль: ${scopeName} | Часть ${idx + 1} из ${finalParts.length} -->\n`;
  const outputText = banner + partContent;
  fs.writeFileSync(partName, outputText, 'utf8');
  const partSize = fs.statSync(partName).size;
  console.log(`[pack:${scopeName}] Создан ${partName} — ${formatKB(partSize)} КБ / 100.0 КБ`);
});

console.log(
  `\n[pack:${scopeName}] Контекст упакован в ${finalParts.length} ч. (< 100 КБ каждая). ` +
    'Доступные профили: npm run pack | pack:app | pack:core | pack:viewer | pack:ui',
);