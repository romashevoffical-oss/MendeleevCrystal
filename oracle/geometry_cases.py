"""Независимый геометрический оракул конструкции Вульфа и стереопроекции (scipy + pymatgen).

Генерирует раздел `crystalCases` для `oracle/reference_cases.json` (schemaVersion = 3):
6 замкнутых эталонных кристаллов по ключевым сингониям с верификацией вершин, площадей граней,
объёма, полной площади поверхности и координат полюсов гномостереографической проекции.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from pymatgen.core import Lattice
from pymatgen.symmetry.groups import SpaceGroup
from scipy.spatial import ConvexHull, HalfspaceIntersection

MatrixTuple = tuple[tuple[int, int, int], tuple[int, int, int], tuple[int, int, int]]

ZERO_CLEAN_EPS = 1e-15
VERTEX_DEDUP_TOL = 1e-7
VERTEX_ON_PLANE_TOL = 1e-6
MIN_FACE_AREA = 1e-7
SURFACE_AREA_SUM_TOL = 1e-6
HEMISPHERE_TOL = 1e-6
PHI_POLE_SQ_TOL = 1e-12
PHI_WRAP_TOL = 1e-12

CRYSTAL_CASE_SPECS: list[dict[str, Any]] = [
    {
        "name": "Галит (куб + октаэдр)",
        "spaceGroupNumber": 225,
        "cell": {
            "a": 5.64,
            "b": 5.64,
            "c": 5.64,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 90.0,
        },
        "forms": [
            {"id": "cube", "hkl": [1, 0, 0], "distance": 1.0},
            {"id": "octa", "hkl": [1, 1, 1], "distance": 1.2},
        ],
    },
    {
        "name": "Рутил",
        "spaceGroupNumber": 136,
        "cell": {
            "a": 4.5937,
            "b": 4.5937,
            "c": 2.9587,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 90.0,
        },
        "forms": [
            {"id": "prism", "hkl": [1, 1, 0], "distance": 1.0},
            {"id": "dipyramid", "hkl": [1, 0, 1], "distance": 1.15},
        ],
    },
    {
        "name": "Корунд",
        "spaceGroupNumber": 167,
        "cell": {
            "a": 4.754,
            "b": 4.754,
            "c": 12.99,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 120.0,
        },
        "forms": [
            {"id": "pinacoid", "hkl": [0, 0, 1], "distance": 1.0},
            {"id": "rhombohedron", "hkl": [1, 0, 4], "distance": 1.0},
            {"id": "prism", "hkl": [1, 1, 0], "distance": 1.1},
        ],
    },
    {
        "name": "Турмалин",
        "spaceGroupNumber": 160,
        "cell": {
            "a": 15.951,
            "b": 15.951,
            "c": 7.24,
            "alpha": 90.0,
            "beta": 90.0,
            "gamma": 120.0,
        },
        "forms": [
            {"id": "pyramid", "hkl": [2, 0, -1], "distance": 1.0},
            {"id": "prism", "hkl": [1, 1, 0], "distance": 1.0},
            {"id": "pedion", "hkl": [0, 0, 1], "distance": 1.2},
        ],
    },
    {
        "name": "Гипс",
        "spaceGroupNumber": 15,
        "cell": {
            "a": 5.679,
            "b": 15.202,
            "c": 6.522,
            "alpha": 90.0,
            "beta": 118.43,
            "gamma": 90.0,
        },
        "forms": [
            {"id": "pinacoid", "hkl": [0, 1, 0], "distance": 1.0},
            {"id": "prism1", "hkl": [1, 1, 0], "distance": 1.1},
            {"id": "prism2", "hkl": [-1, 1, 1], "distance": 1.05},
        ],
    },
    {
        "name": "Альбит",
        "spaceGroupNumber": 2,
        "cell": {
            "a": 8.138,
            "b": 12.789,
            "c": 7.156,
            "alpha": 94.33,
            "beta": 116.57,
            "gamma": 87.65,
        },
        "forms": [
            {"id": "p100", "hkl": [1, 0, 0], "distance": 1.0},
            {"id": "p010", "hkl": [0, 1, 0], "distance": 1.15},
            {"id": "p001", "hkl": [0, 0, 1], "distance": 0.9},
            {"id": "p110", "hkl": [1, 1, 0], "distance": 1.25},
        ],
    },
]


def _clean_zero(val: float, eps: float = ZERO_CLEAN_EPS) -> float:
    """Убирает знаковый нуль (-0.0) и машинный шум около нуля."""
    return 0.0 if abs(val) < eps else float(val)


def _reduce_hkl(h: int, k: int, l: int) -> tuple[int, int, int]:
    """Приводит индексы Миллера (h, k, l) к взаимно простой целочисленной тройке."""
    g = math.gcd(math.gcd(abs(h), abs(k)), abs(l))
    if g == 0:
        raise ValueError("Нулевые индексы Миллера (0, 0, 0) недопустимы.")
    return (int(h // g), int(k // g), int(l // g))


def _to_matrix_tuple(mat: np.ndarray) -> MatrixTuple:
    """Преобразует целочисленную матрицу 3x3 в неизменяемый кортеж кортежей."""
    rounded = np.rint(mat).astype(int)
    if not np.allclose(mat, rounded, atol=1e-8):
        raise RuntimeError(f"Ожидалась целочисленная матрица 3x3, получено:\n{mat}")
    return (
        (int(rounded[0, 0]), int(rounded[0, 1]), int(rounded[0, 2])),
        (int(rounded[1, 0]), int(rounded[1, 1]), int(rounded[1, 2])),
        (int(rounded[2, 0]), int(rounded[2, 1]), int(rounded[2, 2])),
    )


def _extract_miller_matrices(sg_num: int) -> list[np.ndarray]:
    """Извлекает уникальные ковекторные матрицы преобразования индексов Миллера round((R^-1)^T)."""
    sg = SpaceGroup.from_int_number(sg_num)
    unique_direct: set[MatrixTuple] = set()
    for op in sg.symmetry_ops:
        r_mat = np.rint(op.rotation_matrix).astype(int)
        if not np.allclose(op.rotation_matrix, r_mat, atol=1e-8):
            raise RuntimeError(
                f"Нецелочисленная матрица вращения в группе #{sg_num} ({sg.symbol}):\n{op.rotation_matrix}"
            )
        det = int(round(float(np.linalg.det(r_mat))))
        if det not in (-1, 1):
            raise RuntimeError(
                f"Недопустимый определитель det(R)={det} в группе #{sg_num} ({sg.symbol})"
            )
        unique_direct.add(_to_matrix_tuple(r_mat))

    miller_matrices: list[np.ndarray] = []
    for mat_tuple in sorted(unique_direct):
        r_direct = np.array(mat_tuple, dtype=float)
        inv_t = np.linalg.inv(r_direct).T
        r_miller = np.rint(inv_t).astype(int)
        if not np.allclose(inv_t, r_miller, atol=1e-8):
            raise RuntimeError(f"Матрица (R^-1)^T не целочисленная в группе #{sg_num}:\n{inv_t}")
        miller_matrices.append(r_miller)
    return miller_matrices


def _compute_primitive_orbit(
    miller_matrices: list[np.ndarray],
    seed_hkl: list[int],
) -> list[list[int]]:
    """Строит отсортированную симметрийную орбиту примитивных индексов Миллера [h, k, l]."""
    ph, pk, pl = _reduce_hkl(int(seed_hkl[0]), int(seed_hkl[1]), int(seed_hkl[2]))
    h_vec = np.array([ph, pk, pl], dtype=int)
    orbit_set: set[tuple[int, int, int]] = set()
    for r_miller in miller_matrices:
        h_prime = r_miller @ h_vec
        orbit_set.add(_reduce_hkl(int(h_prime[0]), int(h_prime[1]), int(h_prime[2])))
    return [[item[0], item[1], item[2]] for item in sorted(orbit_set)]


def _deduplicate_vertices(raw_vertices: np.ndarray, tol: float = VERTEX_DEDUP_TOL) -> np.ndarray:
    """Склеивает дублирующиеся 3D-вершины пересечения полупространств в пределах допуска tol."""
    unique_list: list[np.ndarray] = []
    for pt in raw_vertices:
        if not any(float(np.linalg.norm(pt - existing)) <= tol for existing in unique_list):
            unique_list.append(np.asarray(pt, dtype=float))
    if len(unique_list) < 4:
        raise RuntimeError(
            f"Недостаточно уникальных вершин замкнутого многогранника: {len(unique_list)}"
        )
    return np.asarray(unique_list, dtype=float)


def _build_plane_basis(normal: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Строит ортонормированный 2D-базис (u, w) в плоскости с единичной нормалью normal."""
    ax = abs(float(normal[0]))
    ay = abs(float(normal[1]))
    az = abs(float(normal[2]))
    if ax <= ay and ax <= az:
        ref = np.array([1.0, 0.0, 0.0], dtype=float)
    elif ay <= az:
        ref = np.array([0.0, 1.0, 0.0], dtype=float)
    else:
        ref = np.array([0.0, 0.0, 1.0], dtype=float)

    u = np.cross(ref, normal)
    u = u / float(np.linalg.norm(u))
    w = np.cross(normal, u)
    w = w / float(np.linalg.norm(w))
    return u, w


def _compute_face_area(
    unique_vertices: np.ndarray,
    normal: np.ndarray,
    distance: float,
) -> float:
    """Вычисляет площадь плоской грани полиэдра через 2D ConvexHull.volume."""
    residuals = np.abs(unique_vertices @ normal - distance)
    on_plane = unique_vertices[residuals <= VERTEX_ON_PLANE_TOL]
    if on_plane.shape[0] < 3:
        return 0.0

    u, w = _build_plane_basis(normal)
    pts_2d = np.column_stack((on_plane @ u, on_plane @ w))
    if np.linalg.matrix_rank(pts_2d - pts_2d[0], tol=1e-9) < 2:
        return 0.0

    # В 2D свойство ConvexHull.volume возвращает площадь выпуклого полигона
    face_hull = ConvexHull(pts_2d)
    return _clean_zero(float(face_hull.volume))


def _project_normal_to_stereo(
    normal: np.ndarray,
) -> tuple[float, float, float, float, str]:
    """Вычисляет координаты полюса (x, y, rho, phi, hemisphere) в установке (+Z центр, +X вниз, +Y вправо)."""
    nx = float(normal[0])
    ny = float(normal[1])
    nz = float(normal[2])

    denom = 1.0 + abs(nz)
    x = _clean_zero(ny / denom)
    y = _clean_zero(nx / denom)

    horiz = math.hypot(nx, ny)
    rho = _clean_zero(math.degrees(math.atan2(horiz, nz)))

    if nx * nx + ny * ny < PHI_POLE_SQ_TOL:
        phi = 0.0
    else:
        raw_phi = math.degrees(math.atan2(nx, ny)) % 360.0
        if raw_phi >= 360.0 - PHI_WRAP_TOL or raw_phi <= PHI_WRAP_TOL:
            phi = 0.0
        else:
            phi = _clean_zero(raw_phi)

    if nz > HEMISPHERE_TOL:
        hemisphere = "upper"
    elif nz < -HEMISPHERE_TOL:
        hemisphere = "lower"
    else:
        hemisphere = "equator"

    return x, y, rho, phi, hemisphere


def _build_single_crystal_case(spec: dict[str, Any]) -> dict[str, Any]:
    """Рассчитывает независимый геометрический эталон для одного замкнутого кристалла."""
    name = str(spec["name"])
    sg_num = int(spec["spaceGroupNumber"])
    raw_cell = spec["cell"]
    cell = {
        "a": _clean_zero(float(raw_cell["a"])),
        "b": _clean_zero(float(raw_cell["b"])),
        "c": _clean_zero(float(raw_cell["c"])),
        "alpha": _clean_zero(float(raw_cell["alpha"])),
        "beta": _clean_zero(float(raw_cell["beta"])),
        "gamma": _clean_zero(float(raw_cell["gamma"])),
    }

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
    miller_matrices = _extract_miller_matrices(sg_num)

    forms_out: list[dict[str, Any]] = []
    planes: list[dict[str, Any]] = []

    for form_spec in spec["forms"]:
        form_id = str(form_spec["id"])
        seed_hkl = [int(x) for x in form_spec["hkl"]]
        distance = _clean_zero(float(form_spec["distance"]))
        if distance <= 0.0:
            raise ValueError(f"Центральное расстояние D должно быть > 0 для {name} ({form_id}).")

        forms_out.append(
            {
                "id": form_id,
                "hkl": seed_hkl,
                "distance": distance,
            }
        )

        orbit = _compute_primitive_orbit(miller_matrices, seed_hkl)
        for face_hkl in orbit:
            g_vec = np.asarray(recip.get_cartesian_coords(face_hkl), dtype=float)
            g_norm = float(np.linalg.norm(g_vec))
            if g_norm <= 0.0:
                raise RuntimeError(f"Нулевой вектор обратной решётки для {name} {face_hkl}")
            normal = g_vec / g_norm
            planes.append(
                {
                    "formId": form_id,
                    "hkl": face_hkl,
                    "normal": normal,
                    "distance": distance,
                }
            )

    # Матрица полупространств n · x - D <= 0 в формате SciPy [nx, ny, nz, -D]
    halfspaces = np.array(
        [
            [
                float(p["normal"][0]),
                float(p["normal"][1]),
                float(p["normal"][2]),
                -float(p["distance"]),
            ]
            for p in planes
        ],
        dtype=float,
    )

    hs = HalfspaceIntersection(halfspaces, np.zeros(3, dtype=float))
    unique_vertices = _deduplicate_vertices(hs.intersections, tol=VERTEX_DEDUP_TOL)
    vertex_count = int(unique_vertices.shape[0])
    bounding_radius = _clean_zero(float(np.max(np.linalg.norm(unique_vertices, axis=1))))

    hull = ConvexHull(unique_vertices)
    volume = _clean_zero(float(hull.volume))
    surface_area = _clean_zero(float(hull.area))

    face_count = 0
    sum_areas = 0.0
    surviving_forms: set[str] = set()
    poles_out: list[dict[str, Any]] = []

    for plane in planes:
        normal = plane["normal"]
        distance = float(plane["distance"])
        form_id = str(plane["formId"])
        face_hkl = [int(x) for x in plane["hkl"]]

        face_area = _compute_face_area(unique_vertices, normal, distance)
        if face_area > MIN_FACE_AREA:
            face_count += 1
            sum_areas += face_area
            surviving_forms.add(form_id)
        else:
            face_area = 0.0

        x, y, rho, phi, hemisphere = _project_normal_to_stereo(normal)
        poles_out.append(
            {
                "formId": form_id,
                "hkl": face_hkl,
                "x": x,
                "y": y,
                "rho": rho,
                "phi": phi,
                "hemisphere": hemisphere,
                "faceArea": face_area,
            }
        )

    if abs(sum_areas - surface_area) > SURFACE_AREA_SUM_TOL:
        raise RuntimeError(
            f"Несовпадение суммы площадей граней ({sum_areas}) с ConvexHull.area ({surface_area}) "
            f"для кристалла {name}"
        )

    declared_forms = {str(f["id"]) for f in forms_out}
    degenerate_forms = sorted(declared_forms - surviving_forms)
    if degenerate_forms:
        raise RuntimeError(
            f"Обнаружены вырожденные (поглощённые) простые формы в эталоне {name}: {degenerate_forms}"
        )

    return {
        "name": name,
        "spaceGroupNumber": sg_num,
        "cell": cell,
        "forms": forms_out,
        "expected": {
            "isClosed": True,
            "vertexCount": vertex_count,
            "faceCount": int(face_count),
            "volume": volume,
            "surfaceArea": surface_area,
            "boundingRadius": bounding_radius,
            "poles": poles_out,
        },
    }


def build_crystal_cases() -> list[dict[str, Any]]:
    """Генерирует 6 замкнутых эталонных кристаллов для геометрической сверки ядра."""
    return [_build_single_crystal_case(spec) for spec in CRYSTAL_CASE_SPECS]