import { Fragment } from 'react';
import type * as React from 'react';
import type { CrystalSystem, MillerIndices } from '../core/index';
import { buildStructuredMillerLabel } from './millerFormat';
import type { MillerBracketKind, NegativeIndexStyle } from './millerFormat';

/** Входные свойства типографского компонента индексов Миллера `MillerLabel`. */
export interface MillerLabelProps {
  /** Целочисленные ненулевые индексы Миллера `(h, k, l)`. */
  readonly hkl: MillerIndices;
  /** Активная кристаллографическая сингония (определяет поддержку `(hkil)`). */
  readonly system: CrystalSystem;
  /** Отображать ли четырёхиндексный символ Бравэ — Миллера для `trigonal` и `hexagonal`. */
  readonly useBravaisMiller: boolean;
  /** Тип скобок: `'pole'` для `(...)` или `'form'` для `{...}` (по умолчанию `'pole'`). */
  readonly brackets?: MillerBracketKind;
  /** Стиль отрицательных индексов: `'overline'` (черта сверху) или `'minus'` (по умолчанию `'overline'`). */
  readonly negativeStyle?: NegativeIndexStyle;
  /** Дополнительные CSS-классы корневого элемента `<span>`. */
  readonly className?: string;
  /** Пользовательская всплывающая подсказка `title` (по умолчанию используется `structured.plainText`). */
  readonly title?: string;
}

/**
 * Декларативный компонент типографской отрисовки индексов Миллера `(hkl)` / `{hkl}` / `(hkil)` / `{hkil}`
 * с чёткой CSS-чертой над отрицательными индексами без смещений Unicode combining overline (`\u0305`).
 */
export function MillerLabel({
  hkl,
  system,
  useBravaisMiller,
  brackets = 'pole',
  negativeStyle = 'overline',
  className,
  title,
}: MillerLabelProps): React.JSX.Element {
  const structured = buildStructuredMillerLabel(
    hkl,
    system,
    useBravaisMiller,
    brackets,
    negativeStyle,
  );

  const mergedClassName = className
    ? `inline-flex items-baseline whitespace-nowrap ${className}`
    : 'inline-flex items-baseline whitespace-nowrap';

  return (
    <span className={mergedClassName} title={title ?? structured.plainText}>
      {structured.openBracket}
      {structured.tokens.map((token, idx) => (
        <Fragment key={idx}>
          {idx > 0 && structured.separated ? '\u00A0' : null}
          {negativeStyle === 'minus' ? (
            token.isNegative ? (
              `−${token.digits}`
            ) : (
              token.digits
            )
          ) : token.isNegative ? (
            <span className="inline-block border-t-[1.5px] border-current leading-[1.02] pt-[0.08em] mx-[0.05em]">
              {token.digits}
            </span>
          ) : (
            token.digits
          )}
        </Fragment>
      ))}
      {structured.closeBracket}
    </span>
  );
}