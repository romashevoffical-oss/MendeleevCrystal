"""Генератор эталонных кристаллографических данных на базе pymatgen.

Формирует файл `oracle/reference_cases.json` для верификации `src/core/`
по всем 7 сингониям с точностью не хуже 1e-5.
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
from pymatgen.core import Lattice


def reduce_hkl(h: int, k: int, l: int) -> list[int]:
    """Приводит индексы Миллера (h, k, l) к взаимно простым целым числам."""
    g = math.gcd(math.gcd(abs(h), abs(k)), abs(l))
    if g == 0:
        raise ValueError("Нулевые индексы Миллера (0, 0, 0) недопустимы.")
    return [h // g, k // g, l // g]


def clean_zero(val: float, eps: float = 1e-15) -> float:
    """Убирает знаковый нуль и машинный шум около нуля для чистого JSON."""
    return 0.0 if abs(val) < eps else float(val)


def clean_matrix(mat: np.ndarray) -> list[list[float]]:
    """Преобразует матрицу 3x3 в список списков без -0.0."""
    return [[clean_zero(float(x)) for x in row] for row in mat]


def clean_vector(vec: np.ndarray) -> list[float]:
    """Преобразует 3D-вектор в список float без -0.0."""
    return [clean_zero(float(x)) for x in vec]


RAW_LATTICE_CASES: list[dict[str, Any]] = [
    {
        "name": "NaCl (Галит)",
        "system": "cubic",
        "cell": {
            "a": 5.64,
            "b": 5.64,
            "c": 5.64,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 90.0,
        },
        "planes": [
            [1, 0, 0],
            [0, 1, 1],
            [1, 1, 1],
            [-1, 2, -1],
            [2, 0, 0],
            [2, 2, 2],
            [2, 0, -4],
        ],
        "anglePairs": [
            [[1, 0, 0], [0, 1, 0]],
            [[1, 0, 0], [1, 1, 1]],
            [[1, 1, 1], [-1, 1, 1]],
            [[1, 0, 0], [2, 0, 0]],
            [[1, 1, 0], [-1, -1, 0]],
        ],
    },
    {
        "name": "Рутил (TiO2)",
        "system": "tetragonal",
        "cell": {
            "a": 4.5937,
            "b": 4.5937,
            "c": 2.9587,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 90.0,
        },
        "planes": [
            [1, 0, 0],
            [0, 0, 1],
            [1, 1, 0],
            [1, 0, 1],
            [1, 1, 1],
            [-2, 1, 1],
            [4, 0, 2],
        ],
        "anglePairs": [
            [[1, 0, 0], [1, 1, 0]],
            [[0, 0, 1], [1, 0, 1]],
            [[1, 0, 1], [0, 1, 1]],
            [[1, 1, 1], [2, 2, 2]],
        ],
    },
    {
        "name": "Кордиерит",
        "system": "orthorhombic",
        "cell": {
            "a": 17.083,
            "b": 9.738,
            "c": 9.335,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 90.0,
        },
        "planes": [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
            [1, 1, 0],
            [1, 1, 1],
            [-3, 1, 2],
            [2, 0, -4],
        ],
        "anglePairs": [
            [[1, 0, 0], [1, 1, 0]],
            [[0, 1, 0], [0, 1, 1]],
            [[1, 1, 1], [1, -1, 1]],
        ],
    },
    {
        "name": "Корунд (Al2O3)",
        "system": "trigonal",
        "cell": {
            "a": 4.754,
            "b": 4.754,
            "c": 12.99,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 120.0,
        },
        "planes": [
            [0, 0, 1],
            [1, 0, 0],
            [1, 1, 0],
            [1, 0, 1],
            [0, 1, 2],
            [-1, 2, -3],
            [0, 0, 6],
        ],
        "anglePairs": [
            [[1, 0, 0], [0, 1, 0]],
            [[1, 0, 0], [1, 1, 0]],
            [[0, 0, 1], [1, 0, 1]],
            [[1, 0, 1], [-1, 1, 1]],
        ],
    },
    {
        "name": "Турмалин",
        "system": "trigonal",
        "cell": {
            "a": 15.951,
            "b": 15.951,
            "c": 7.24,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 120.0,
        },
        "planes": [
            [1, 0, 0],
            [1, 1, 0],
            [1, 0, 1],
            [0, 2, 1],
            [-1, 1, -1],
            [2, 2, 0],
            [3, 0, -3],
        ],
        "anglePairs": [
            [[1, 0, 0], [1, 0, 1]],
            [[1, 0, 1], [0, 1, 1]],
            [[1, 1, 0], [-1, 2, 0]],
        ],
    },
    {
        "name": "Берилл",
        "system": "hexagonal",
        "cell": {
            "a": 9.21,
            "b": 9.21,
            "c": 9.19,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 120.0,
        },
        "planes": [
            [0, 0, 1],
            [1, 0, 0],
            [1, 1, 0],
            [1, 0, 1],
            [1, 1, 2],
            [2, -1, 1],
            [2, 0, 2],
        ],
        "anglePairs": [
            [[0, 0, 1], [1, 0, 1]],
            [[0, 0, 1], [1, 1, 2]],
            [[1, 0, 0], [0, 1, 0]],
            [[1, 0, 1], [2, 0, 2]],
        ],
    },
    {
        "name": "Гипс",
        "system": "monoclinic",
        "cell": {
            "a": 5.679,
            "b": 15.202,
            "c": 6.522,
            "alpha": 90.0,
            "beta": 118.43,
            "gamma": 90.0,
        },
        "planes": [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
            [1, 1, 0],
            [-1, 1, 1],
            [1, 2, -1],
            [4, 0, 2],
            [2, 0, -4],
        ],
        "anglePairs": [
            [[1, 0, 0], [0, 0, 1]],
            [[0, 1, 0], [1, 1, 0]],
            [[-1, 1, 1], [-1, -1, 1]],
            [[2, 0, 1], [4, 0, 2]],
        ],
    },
    {
        "name": "Альбит",
        "system": "triclinic",
        "cell": {
            "a": 8.138,
            "b": 12.789,
            "c": 7.156,
            "alpha": 94.33,
            "beta": 116.57,
            "gamma": 87.65,
        },
        "planes": [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
            [1, 1, 0],
            [1, -1, 0],
            [-2, 0, 1],
            [1, 1, -1],
            [2, 2, -2],
        ],
        "anglePairs": [
            [[0, 1, 0], [0, 0, 1]],
            [[1, 1, 0], [1, -1, 0]],
            [[1, 0, 0], [-2, 0, 1]],
            [[1, 1, -1], [-1, -1, 1]],
        ],
    },
]


def build_case(spec: dict[str, Any]) -> dict[str, Any]:
    """Строит эталонную запись для одной кристаллической решётки через pymatgen."""
    cell = spec["cell"]
    lattice = Lattice.from_parameters(
        a=cell["a"],
        b=cell["b"],
        c=cell["c"],
        alpha=cell["alpha"],
        beta=cell["beta"],
        gamma=cell["gamma"],
        vesta=False,
    )
    recip = lattice.reciprocal_lattice_crystallographic

    direct_matrix = lattice.matrix.T
    reciprocal_matrix = recip.matrix.T

    planes_out: list[dict[str, Any]] = []
    for hkl in spec["planes"]:
        g_vec = np.asarray(recip.get_cartesian_coords(hkl), dtype=float)
        g_norm = float(np.linalg.norm(g_vec))
        d_spacing = float(lattice.d_hkl(hkl))
        if not math.isclose(d_spacing, 1.0 / g_norm, rel_tol=1e-12, abs_tol=1e-12):
            raise RuntimeError(f"Несовпадение d_hkl для {spec['name']} {hkl}")

        normal = g_vec / g_norm
        planes_out.append(
            {
                "hkl": list(hkl),
                "primitiveHkl": reduce_hkl(hkl[0], hkl[1], hkl[2]),
                "dSpacing": d_spacing,
                "normal": clean_vector(normal),
            }
        )

    angle_pairs_out: list[dict[str, Any]] = []
    for hkl1, hkl2 in spec["anglePairs"]:
        g1 = np.asarray(recip.get_cartesian_coords(hkl1), dtype=float)
        g2 = np.asarray(recip.get_cartesian_coords(hkl2), dtype=float)
        n1 = g1 / np.linalg.norm(g1)
        n2 = g2 / np.linalg.norm(g2)
        cos_theta = float(np.clip(np.dot(n1, n2), -1.0, 1.0))
        angle_deg = clean_zero(float(np.degrees(np.arccos(cos_theta))))
        angle_pairs_out.append(
            {
                "hkl1": list(hkl1),
                "hkl2": list(hkl2),
                "angleDeg": angle_deg,
            }
        )

    return {
        "name": spec["name"],
        "system": spec["system"],
        "cell": cell,
        "volume": float(lattice.volume),
        "directMatrix": clean_matrix(direct_matrix),
        "reciprocalMatrix": clean_matrix(reciprocal_matrix),
        "planes": planes_out,
        "anglePairs": angle_pairs_out,
    }


def main() -> None:
    """Генерирует и сохраняет `oracle/reference_cases.json`."""
    lattice_cases = [build_case(spec) for spec in RAW_LATTICE_CASES]
    payload = {
        "schemaVersion": 1,
        "latticeCases": lattice_cases,
    }

    out_path = Path(__file__).resolve().parent / "reference_cases.json"
    out_path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Сгенерировано кейсов решётки: {len(lattice_cases)} -> {out_path}")


if __name__ == "__main__":
    main()