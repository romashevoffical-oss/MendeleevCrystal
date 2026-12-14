"""Генератор эталонных кристаллографических данных на базе pymatgen.

Формирует файл `oracle/reference_cases.json` (schemaVersion = 2) для верификации `src/core/`
по всем 7 сингониям, 32 точечным группам (42 установкам) и 230 пространственным группам ITA.
"""

from __future__ import annotations
from geometry_cases import build_crystal_cases

import json
import math
from pathlib import Path
from typing import Any

import numpy as np
from pymatgen.core import Lattice
from pymatgen.symmetry.groups import SpaceGroup

MatrixTuple = tuple[tuple[int, int, int], tuple[int, int, int], tuple[int, int, int]]

INVERSION_MATRIX: MatrixTuple = (
    (-1, 0, 0),
    (0, -1, 0),
    (0, 0, -1),
)

# Правые матрицы перестановки базисных осей (det(P) = +1, x_new = P * x_old)
# P_B_TO_C: (x', y', z') = (z, x, y) — переводит уникальную ось b (индекс 1) в ось c (индекс 2)
# и переводит орторомбическую установку mm2 (ось 2 вдоль c) в 2mm (ось 2 вдоль a).
P_B_TO_C = np.array(
    [
        [0, 0, 1],
        [1, 0, 0],
        [0, 1, 0],
    ],
    dtype=int,
)

# P_C_TO_B: (x', y', z') = (y, z, x) — переводит орторомбическую установку mm2 в m2m (ось 2 вдоль b).
P_C_TO_B = np.array(
    [
        [0, 1, 0],
        [0, 0, 1],
        [1, 0, 0],
    ],
    dtype=int,
)

TEST_ORBIT_SEEDS: list[tuple[int, int, int]] = [
    (1, 0, 0),
    (0, 1, 0),
    (0, 0, 1),
    (1, 1, 0),
    (1, 0, 1),
    (0, 1, 1),
    (1, 1, 1),
    (2, 1, 3),
    (2, 0, -1),
]

# Все 42 конфигурации (32 точечные группы + 10 альтернативных установок):
# (pointGroup, setting, system, representativeSpaceGroup, expectedOrder, basisPermutation)
SYMMETRY_CASE_SPECS: list[
    tuple[str, str, str, int, int, np.ndarray | None]
] = [
    # Триклинная сингония (2)
    ("1", "standard", "triclinic", 1, 1, None),
    ("-1", "standard", "triclinic", 2, 2, None),
    # Моноклинная сингония (3 группы × 2 установки = 6)
    ("2", "unique_b", "monoclinic", 3, 2, None),
    ("2", "unique_c", "monoclinic", 3, 2, P_B_TO_C),
    ("m", "unique_b", "monoclinic", 6, 2, None),
    ("m", "unique_c", "monoclinic", 6, 2, P_B_TO_C),
    ("2/m", "unique_b", "monoclinic", 10, 4, None),
    ("2/m", "unique_c", "monoclinic", 10, 4, P_B_TO_C),
    # Ромбическая (орторомбическая) сингония (5)
    ("222", "standard", "orthorhombic", 16, 4, None),
    ("mm2", "mm2", "orthorhombic", 25, 4, None),
    ("mm2", "m2m", "orthorhombic", 25, 4, P_C_TO_B),
    ("mm2", "2mm", "orthorhombic", 25, 4, P_B_TO_C),
    ("mmm", "standard", "orthorhombic", 47, 8, None),
    # Тетрагональная сингония (8)
    ("4", "standard", "tetragonal", 75, 4, None),
    ("-4", "standard", "tetragonal", 81, 4, None),
    ("4/m", "standard", "tetragonal", 83, 8, None),
    ("422", "standard", "tetragonal", 89, 8, None),
    ("4mm", "standard", "tetragonal", 99, 8, None),
    ("-42m", "-42m", "tetragonal", 111, 8, None),
    ("-42m", "-4m2", "tetragonal", 115, 8, None),
    ("4/mmm", "standard", "tetragonal", 123, 16, None),
    # Тригональная сингония (8)
    ("3", "standard", "trigonal", 143, 3, None),
    ("-3", "standard", "trigonal", 147, 6, None),
    ("32", "321", "trigonal", 150, 6, None),
    ("32", "312", "trigonal", 149, 6, None),
    ("3m", "3m1", "trigonal", 156, 6, None),
    ("3m", "31m", "trigonal", 157, 6, None),
    ("-3m", "-3m1", "trigonal", 164, 12, None),
    ("-3m", "-31m", "trigonal", 162, 12, None),
    # Гексагональная сингония (8)
    ("6", "standard", "hexagonal", 168, 6, None),
    ("-6", "standard", "hexagonal", 174, 6, None),
    ("6/m", "standard", "hexagonal", 175, 12, None),
    ("622", "standard", "hexagonal", 177, 12, None),
    ("6mm", "standard", "hexagonal", 183, 12, None),
    ("-6m2", "-6m2", "hexagonal", 187, 12, None),
    ("-6m2", "-62m", "hexagonal", 189, 12, None),
    ("6/mmm", "standard", "hexagonal", 191, 24, None),
    # Кубическая сингония (5)
    ("23", "standard", "cubic", 195, 12, None),
    ("m-3", "standard", "cubic", 200, 24, None),
    ("432", "standard", "cubic", 207, 24, None),
    ("-43m", "standard", "cubic", 215, 24, None),
    ("m-3m", "standard", "cubic", 221, 48, None),
]

MINERAL_REGRESSION_SPECS: list[dict[str, Any]] = [
    {
        "name": "Турмалин",
        "spaceGroupNumber": 160,
        "expectedSymbol": "R3m",
        "pointGroup": "3m",
        "setting": "3m1",
        "system": "trigonal",
        "seeds": [
            ([2, 0, -1], 3),
            ([1, 1, 0], 6),
            ([2, 1, -2], 6),
        ],
    },
    {
        "name": "Корунд",
        "spaceGroupNumber": 167,
        "expectedSymbol": "R-3c",
        "pointGroup": "-3m",
        "setting": "-3m1",
        "system": "trigonal",
        "seeds": [
            ([1, 0, 4], 6),
            ([1, 1, 6], 12),
            ([2, 1, 4], 12),
        ],
    },
    {
        "name": "Кордиерит",
        "spaceGroupNumber": 66,
        "expectedSymbol": "Cccm",
        "pointGroup": "mmm",
        "setting": "standard",
        "system": "orthorhombic",
        "seeds": [
            ([1, 0, 0], 2),
            ([1, 1, 0], 4),
            ([1, 1, 2], 8),
        ],
    },
]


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


def to_matrix_tuple(mat: np.ndarray) -> MatrixTuple:
    """Преобразует целочисленную матрицу 3x3 в неизменяемый кортеж кортежей."""
    rounded = np.rint(mat).astype(int)
    if not np.allclose(mat, rounded, atol=1e-8):
        raise RuntimeError(f"Ожидалась целочисленная матрица 3x3, получено:\n{mat}")
    return (
        (int(rounded[0, 0]), int(rounded[0, 1]), int(rounded[0, 2])),
        (int(rounded[1, 0]), int(rounded[1, 1]), int(rounded[1, 2])),
        (int(rounded[2, 0]), int(rounded[2, 1]), int(rounded[2, 2])),
    )


def extract_direct_rotations(
    sg: SpaceGroup,
    basis_perm: np.ndarray | None = None,
) -> list[np.ndarray]:
    """Извлекает уникальные целочисленные матрицы поворота R из пространственной группы ITA."""
    p_inv: np.ndarray | None = None
    if basis_perm is not None:
        p_inv = np.rint(np.linalg.inv(basis_perm.astype(float))).astype(int)

    unique: set[MatrixTuple] = set()
    for op in sg.symmetry_ops:
        r_mat = np.rint(op.rotation_matrix).astype(int)
        if not np.allclose(op.rotation_matrix, r_mat, atol=1e-8):
            raise RuntimeError(
                f"Нецелочисленная матрица вращения в группе {sg.symbol}: {op.rotation_matrix}"
            )
        if basis_perm is not None and p_inv is not None:
            r_mat = basis_perm @ r_mat @ p_inv

        det = int(round(float(np.linalg.det(r_mat))))
        if det not in (-1, 1):
            raise RuntimeError(
                f"Недопустимый определитель det(R)={det} в группе {sg.symbol}"
            )
        unique.add(to_matrix_tuple(r_mat))

    return [np.array(m, dtype=int) for m in sorted(unique)]


def compute_miller_matrix(r_direct: np.ndarray) -> np.ndarray:
    """Вычисляет матрицу преобразования индексов Миллера R_miller = round((R^-1)^T)."""
    inv_t = np.linalg.inv(r_direct.astype(float)).T
    r_miller = np.rint(inv_t).astype(int)
    if not np.allclose(inv_t, r_miller, atol=1e-8):
        raise RuntimeError(f"Матрица (R^-1)^T не целочисленная:\n{inv_t}")
    return r_miller


def compute_orbit(
    miller_matrices: list[np.ndarray],
    seed_hkl: tuple[int, int, int] | list[int],
) -> list[list[int]]:
    """Генерирует отсортированную орбиту уникальных целых троек [h, k, l] для грани."""
    h_vec = np.array(seed_hkl, dtype=int)
    orbit_set: set[tuple[int, int, int]] = set()
    for r_miller in miller_matrices:
        h_prime = r_miller @ h_vec
        orbit_set.add((int(h_prime[0]), int(h_prime[1]), int(h_prime[2])))
    return [list(item) for item in sorted(orbit_set)]


def sample_test_lattice(system: str, setting: str) -> Lattice:
    """Создаёт тестовую решётку данной сингонии и установки для проверки ортогональности Q = M R M^-1."""
    if system == "triclinic":
        return Lattice.from_parameters(5.1, 6.2, 7.3, 81.0, 85.0, 74.0, vesta=False)
    if system == "monoclinic":
        if setting == "unique_c":
            return Lattice.from_parameters(5.1, 6.2, 7.3, 90.0, 90.0, 114.0, vesta=False)
        return Lattice.from_parameters(5.1, 6.2, 7.3, 90.0, 114.0, 90.0, vesta=False)
    if system == "orthorhombic":
        return Lattice.from_parameters(5.1, 6.2, 7.3, 90.0, 90.0, 90.0, vesta=False)
    if system == "tetragonal":
        return Lattice.from_parameters(5.1, 5.1, 7.3, 90.0, 90.0, 90.0, vesta=False)
    if system in ("trigonal", "hexagonal"):
        return Lattice.from_parameters(5.1, 5.1, 7.3, 90.0, 90.0, 120.0, vesta=False)
    if system == "cubic":
        return Lattice.from_parameters(5.5, 5.5, 5.5, 90.0, 90.0, 90.0, vesta=False)
    raise ValueError(f"Неизвестная сингония: {system}")


def verify_cartesian_symmetry(
    system: str,
    setting: str,
    direct_matrices: list[np.ndarray],
    miller_matrices: list[np.ndarray],
) -> None:
    """Проверяет ортогональность декартовых операторов Q = M R M^-1 и ковариантность нормалей."""
    lattice = sample_test_lattice(system, setting)
    m_mat = lattice.matrix.T
    m_inv = np.linalg.inv(m_mat)
    m_star = lattice.reciprocal_lattice_crystallographic.matrix.T
    identity = np.eye(3)

    h_test = np.array([2.0, 1.0, 3.0])
    g_test = m_star @ h_test

    for r_dir, r_mil in zip(direct_matrices, miller_matrices, strict=True):
        q_cart = m_mat @ r_dir.astype(float) @ m_inv
        if not np.allclose(q_cart.T @ q_cart, identity, atol=1e-10):
            raise RuntimeError(
                f"Неортогональный оператор Q в {system} ({setting}):\n{q_cart}"
            )
        g_prime = m_star @ (r_mil.astype(float) @ h_test)
        if not np.allclose(q_cart @ g_test, g_prime, atol=1e-10):
            raise RuntimeError(
                f"Нарушение тождества Q * g_hkl == g_(R_miller * hkl) в {system} ({setting})"
            )


def clean_sg_symbol(symbol: str) -> str:
    """Удаляет технические суффиксы установки pymatgen (например, ':H', ':2')."""
    return symbol.split(":")[0]


def system_from_sg_number(sg_num: int) -> str:
    """Возвращает каноническую сингонию по номеру пространственной группы ITA (1..230)."""
    if 1 <= sg_num <= 2:
        return "triclinic"
    if 3 <= sg_num <= 15:
        return "monoclinic"
    if 16 <= sg_num <= 74:
        return "orthorhombic"
    if 75 <= sg_num <= 142:
        return "tetragonal"
    if 143 <= sg_num <= 167:
        return "trigonal"
    if 168 <= sg_num <= 194:
        return "hexagonal"
    if 195 <= sg_num <= 230:
        return "cubic"
    raise ValueError(f"Недопустимый номер пространственной группы: {sg_num}")


def build_symmetry_cases() -> tuple[
    list[dict[str, Any]],
    dict[frozenset[MatrixTuple], dict[str, Any]],
]:
    """Строит эталоны всех 42 конфигураций точечной симметрии и индекс матричных групп."""
    symmetry_cases: list[dict[str, Any]] = []
    fingerprint_map: dict[frozenset[MatrixTuple], dict[str, Any]] = {}

    for pg_symbol, setting, system, sg_num, expected_order, perm in SYMMETRY_CASE_SPECS:
        sg = SpaceGroup.from_int_number(sg_num)
        direct_matrices = extract_direct_rotations(sg, perm)
        if len(direct_matrices) != expected_order:
            raise RuntimeError(
                f"Несовпадение порядка для {pg_symbol} ({setting}): "
                f"ожидалось {expected_order}, получено {len(direct_matrices)}"
            )

        miller_matrices = [compute_miller_matrix(r) for r in direct_matrices]
        verify_cartesian_symmetry(system, setting, direct_matrices, miller_matrices)

        matrix_tuples = frozenset(to_matrix_tuple(r) for r in direct_matrices)
        if matrix_tuples in fingerprint_map:
            prev = fingerprint_map[matrix_tuples]
            raise RuntimeError(
                f"Дубликат набора матриц между {pg_symbol} ({setting}) "
                f"и {prev['pointGroup']} ({prev['setting']})"
            )

        is_centrosymmetric = INVERSION_MATRIX in matrix_tuples

        orbits: dict[str, list[list[int]]] = {}
        for h, k, l in TEST_ORBIT_SEEDS:
            key = f"{h},{k},{l}"
            orbits[key] = compute_orbit(miller_matrices, (h, k, l))

        entry = {
            "pointGroup": pg_symbol,
            "setting": setting,
            "system": system,
            "order": len(direct_matrices),
            "isCentrosymmetric": is_centrosymmetric,
            "representativeSpaceGroup": sg_num,
            "orbits": orbits,
        }
        symmetry_cases.append(entry)
        fingerprint_map[matrix_tuples] = {
            "pointGroup": pg_symbol,
            "setting": setting,
            "system": system,
            "order": len(direct_matrices),
        }

    return symmetry_cases, fingerprint_map


def build_space_group_table(
    fingerprint_map: dict[frozenset[MatrixTuple], dict[str, Any]],
) -> list[dict[str, Any]]:
    """Строит эталонную таблицу всех 230 пространственных групп ITA (1..230)."""
    table: list[dict[str, Any]] = []

    for sg_num in range(1, 231):
        sg = SpaceGroup.from_int_number(sg_num)
        direct_matrices = extract_direct_rotations(sg)
        fingerprint = frozenset(to_matrix_tuple(r) for r in direct_matrices)

        if fingerprint not in fingerprint_map:
            raise RuntimeError(
                f"Пространственная группа #{sg_num} ({sg.symbol}) не сопоставлена "
                f"ни с одной из 42 конфигураций точечных групп."
            )

        matched = fingerprint_map[fingerprint]
        expected_system = system_from_sg_number(sg_num)
        if matched["system"] != expected_system:
            raise RuntimeError(
                f"Несовпадение сингонии для группы #{sg_num}: "
                f"{matched['system']} != {expected_system}"
            )

        table.append(
            {
                "number": sg_num,
                "symbol": clean_sg_symbol(sg.symbol),
                "pointGroup": matched["pointGroup"],
                "setting": matched["setting"],
                "system": matched["system"],
                "order": matched["order"],
            }
        )

    return table


def build_mineral_regression_cases() -> list[dict[str, Any]]:
    """Строит регрессионные эталоны простых форм реальных минералов (Турмалин, Корунд, Кордиерит)."""
    cases: list[dict[str, Any]] = []

    for spec in MINERAL_REGRESSION_SPECS:
        sg = SpaceGroup.from_int_number(spec["spaceGroupNumber"])
        symbol = clean_sg_symbol(sg.symbol)
        if symbol != spec["expectedSymbol"]:
            raise RuntimeError(
                f"Ожидался символ {spec['expectedSymbol']} для #{spec['spaceGroupNumber']}, "
                f"получено {symbol}"
            )

        direct_matrices = extract_direct_rotations(sg)
        miller_matrices = [compute_miller_matrix(r) for r in direct_matrices]

        forms_out: list[dict[str, Any]] = []
        orbits_out: dict[str, list[list[int]]] = {}

        for seed_hkl, expected_count in spec["seeds"]:
            orbit = compute_orbit(miller_matrices, seed_hkl)
            if len(orbit) != expected_count:
                raise RuntimeError(
                    f"Несовпадение кратности формы {seed_hkl} для минерала {spec['name']}: "
                    f"ожидалось {expected_count}, получено {len(orbit)}"
                )
            key = f"{seed_hkl[0]},{seed_hkl[1]},{seed_hkl[2]}"
            orbits_out[key] = orbit
            forms_out.append(
                {
                    "hkl": list(seed_hkl),
                    "multiplicity": len(orbit),
                    "orbit": orbit,
                }
            )

        cases.append(
            {
                "name": spec["name"],
                "spaceGroupNumber": spec["spaceGroupNumber"],
                "spaceGroupSymbol": symbol,
                "pointGroup": spec["pointGroup"],
                "setting": spec["setting"],
                "system": spec["system"],
                "forms": forms_out,
                "orbits": orbits_out,
            }
        )

    return cases


def _is_primitive_json(val: Any) -> bool:
    return val is None or isinstance(val, (bool, int, float, str))


def _is_int_list(val: Any) -> bool:
    return isinstance(val, list) and all(
        isinstance(x, int) and not isinstance(x, bool) for x in val
    )


def format_compact_json(value: Any, indent: int = 2, level: int = 0) -> str:
    """Форматирует JSON с indent=2, записывая векторы, матрицы 3x3 и орбиты [h, k, l] компактно."""
    if _is_primitive_json(value):
        return json.dumps(value, ensure_ascii=False)

    pad = " " * (indent * level)
    child_pad = " " * (indent * (level + 1))

    if isinstance(value, list):
        if not value:
            return "[]"

        # Вектор чисел / примитивов в одну строку: [1, 0, -1]
        if all(_is_primitive_json(item) for item in value):
            return "[" + ", ".join(json.dumps(item, ensure_ascii=False) for item in value) + "]"

        # Список целочисленных троек (орбиты [h, k, l] или пары индексов) в одну строку
        if all(_is_int_list(item) for item in value):
            inner = ", ".join(
                "[" + ", ".join(str(x) for x in item) + "]" for item in value
            )
            return f"[{inner}]"

        items_str = [format_compact_json(item, indent, level + 1) for item in value]
        return "[\n" + ",\n".join(f"{child_pad}{s}" for s in items_str) + f"\n{pad}]"

    if isinstance(value, dict):
        if not value:
            return "{}"

        # Короткие плоские словари (например, cell и строки spaceGroupTable) — в одну строку
        if all(_is_primitive_json(v) for v in value.values()):
            inline = (
                "{"
                + ", ".join(
                    f"{json.dumps(str(k), ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)}"
                    for k, v in value.items()
                )
                + "}"
            )
            if len(inline) <= 125:
                return inline

        entries = [
            f"{child_pad}{json.dumps(str(k), ensure_ascii=False)}: "
            f"{format_compact_json(v, indent, level + 1)}"
            for k, v in value.items()
        ]
        return "{\n" + ",\n".join(entries) + f"\n{pad}}}"

    raise TypeError(f"Неподдерживаемый тип для JSON-сериализации: {type(value)!r}")


def main() -> None:
    """Генерирует и сохраняет `oracle/reference_cases.json` (schemaVersion = 3)."""
    lattice_cases = [build_case(spec) for spec in RAW_LATTICE_CASES]
    symmetry_cases, fingerprint_map = build_symmetry_cases()
    space_group_table = build_space_group_table(fingerprint_map)
    mineral_regression_cases = build_mineral_regression_cases()
    crystal_cases = build_crystal_cases()
    if len(symmetry_cases) != 42:
        raise RuntimeError(f"Ожидалось 42 конфигурации симметрии, получено {len(symmetry_cases)}")
    if len(space_group_table) != 230:
        raise RuntimeError(f"Ожидалось 230 пространственных групп, получено {len(space_group_table)}")
    if len(crystal_cases) != 6:
        raise RuntimeError(f"Ожидалось 6 эталонных кристаллов, получено {len(crystal_cases)}")
    payload = {
        "schemaVersion": 3,
        "latticeCases": lattice_cases,
        "symmetryCases": symmetry_cases,
        "spaceGroupTable": space_group_table,
        "mineralRegressionCases": mineral_regression_cases,
        "crystalCases": crystal_cases,
    }
    json_text = format_compact_json(payload, indent=2) + "\n"
    if json.loads(json_text) != payload:
        raise RuntimeError("Проверка целостности компактного JSON не пройдена.")
    out_path = Path(__file__).resolve().parent / "reference_cases.json"
    out_path.write_text(json_text, encoding="utf-8")
    print(
        f"Сгенерировано: latticeCases={len(lattice_cases)}, "
        f"symmetryCases={len(symmetry_cases)}, "
        f"spaceGroupTable={len(space_group_table)}, "
        f"mineralRegressionCases={len(mineral_regression_cases)}, "
        f"crystalCases={len(crystal_cases)} -> {out_path}"
    )


if __name__ == "__main__":
    main()