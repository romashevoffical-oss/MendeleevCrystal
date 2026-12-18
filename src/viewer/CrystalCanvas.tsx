import { useEffect, useRef } from 'react';
import type * as React from 'react';
import * as THREE from 'three';
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js';
import type { CrystalMesh, LatticeData, StereoPole } from '../core/index';
import {
  buildCrystalGeometryBuffers,
  buildCrystallographicAxes,
  buildFaceColorBuffer,
  buildFaceOutlinePositions,
  computeCameraPresetPose,
} from './crystalSceneGeometry';
import type {
  CameraPresetPose,
  CrystallographicAxisSpec,
} from './crystalSceneGeometry';
import type {
  CameraPresetView,
  CameraProjectionMode,
  Viewer3DSettings,
  ViewerHighlightState,
} from './types';

/** Вертикальный угол обзора перспективной камеры (в градусах). */
const PERSPECTIVE_FOV_DEG = 38;
/** Ближняя плоскость отсечения камер Three.js. */
const CAMERA_NEAR = 0.01;
/** Дальняя плоскость отсечения камер Three.js. */
const CAMERA_FAR = 500;
/** Скорость экранного трекбол-вращения `TrackballControls`. */
const TRACKBALL_ROTATE_SPEED = 2.6;
/** Скорость масштабирования колёсиком `TrackballControls`. */
const TRACKBALL_ZOOM_SPEED = 1.15;
/** Скорость панорамирования правой кнопкой `TrackballControls`. */
const TRACKBALL_PAN_SPEED = 0.7;
/** Коэффициент плавного затухания инерции вращения `TrackballControls`. */
const TRACKBALL_DAMPING_FACTOR = 0.18;
/** Минимальная дистанция камеры `TrackballControls`. */
const CONTROLS_MIN_DISTANCE = 0.4;
/** Максимальная дистанция камеры `TrackballControls`. */
const CONTROLS_MAX_DISTANCE = 100;
/** Нижняя граница зума ортографической камеры при пересчёте дистанции (защита от деления на ноль). */
const MIN_ORTHO_ZOOM = 0.05;
/** Максимальное смещение курсора (в px), при котором `pointerup` считается кликом, а не вращением. */
const CLICK_DRAG_THRESHOLD_PX = 5;
/** Базовый вектор `+Y` для ориентации `ConeGeometry` кватернионом вдоль оси. */
const CONE_BASE_UP_AXIS = new THREE.Vector3(0, 1, 0);

/** Входные свойства интерактивного 3D-рендерера кристалла `CrystalCanvas` (Three.js, `Z-up`). */
export interface CrystalCanvasProps {
  /** Выпуклый 3D-многогранник Вульфа из математического ядра. */
  readonly mesh: CrystalMesh;
  /** Полюсы гномостереографической проекции для двусторонней связки `3D ↔ 2D`. */
  readonly poles: readonly StereoPole[];
  /** Метрические данные и матрица ортогонализации элементарной ячейки (для осей `a, b, c`). */
  readonly lattice: LatticeData;
  /** Настройки отображения 3D-сцены (режим камеры, рёбра, оси, нормали, прозрачность). */
  readonly settings: Viewer3DSettings;
  /** Текущее состояние наведения и выбора полюса/грани. */
  readonly highlight: ViewerHighlightState;
  /** Импульсный триггер установки предустановленного ракурса камеры (срабатывает по `nonce`). */
  readonly cameraPreset?: {
    readonly view: CameraPresetView;
    readonly nonce: number;
  };
  /** Обработчик наведения курсора на грань кристалла (`null` при уходе с кристалла). */
  readonly onHoverPole?: (poleIndex: number | null) => void;
  /** Обработчик выбора/сброса грани кликом (`null` при повторном клике или клике в фон). */
  readonly onSelectPole?: (poleIndex: number | null) => void;
  /** Опциональный `ref` на WebGL `<canvas>` (для экспорта растрового снимка PNG). */
  readonly canvasRef?: React.Ref<HTMLCanvasElement>;
  /** Дополнительные CSS-классы корневого контейнера. */
  readonly className?: string;
}

/** Внутренние ссылки на объекты живой WebGL-сцены Three.js. */
interface CrystalSceneContext {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly orthoCamera: THREE.OrthographicCamera;
  readonly perspCamera: THREE.PerspectiveCamera;
  readonly controls: TrackballControls;
  readonly crystalMesh: THREE.Mesh<
    THREE.BufferGeometry,
    THREE.MeshStandardMaterial
  >;
  readonly crystalMaterial: THREE.MeshStandardMaterial;
  readonly edgesLines: THREE.LineSegments<
    THREE.BufferGeometry,
    THREE.LineBasicMaterial
  >;
  readonly normalsLines: THREE.LineSegments<
    THREE.BufferGeometry,
    THREE.LineBasicMaterial
  >;
  readonly outlineLines: THREE.LineSegments<
    THREE.BufferGeometry,
    THREE.LineBasicMaterial
  >;
  readonly axesGroup: THREE.Group;
  cameraMode: CameraProjectionMode;
  orthoHalfSize: number;
  aspect: number;
}

/** Безопасно привязывает или обнуляет React callback-ref либо `RefObject` для `<canvas>`. */
function assignCanvasRef(
  ref: React.Ref<HTMLCanvasElement> | undefined,
  element: HTMLCanvasElement | null,
): void {
  if (!ref) {
    return;
  }
  if (typeof ref === 'function') {
    ref(element);
    return;
  }
  (ref as { current: HTMLCanvasElement | null }).current = element;
}

/** Обновляет границы усечённого параллелепипеда `OrthographicCamera` с сохранением `orthoHalfSize` и `aspect`. */
function updateOrthographicFrustum(
  camera: THREE.OrthographicCamera,
  orthoHalfSize: number,
  aspect: number,
): void {
  const safeHalfSize = Math.max(orthoHalfSize, 1e-3);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const halfWidth =
    safeAspect >= 1 ? safeHalfSize * safeAspect : safeHalfSize;
  const halfHeight =
    safeAspect >= 1 ? safeHalfSize : safeHalfSize / safeAspect;
  camera.left = -halfWidth;
  camera.right = halfWidth;
  camera.top = halfHeight;
  camera.bottom = -halfHeight;
  camera.updateProjectionMatrix();
}

/**
 * Применяет предустановленную позу `CameraPresetPose` одновременно к обеим камерам
 * и мгновенно гасит остаточную инерцию `TrackballControls`.
 */
function applyCameraPresetPose(
  ctx: CrystalSceneContext,
  pose: CameraPresetPose,
): void {
  const { orthoCamera, perspCamera, controls } = ctx;
  const [px, py, pz] = pose.position;
  const [tx, ty, tz] = pose.target;
  const [ux, uy, uz] = pose.up;

  ctx.orthoHalfSize = pose.orthoHalfSize;

  orthoCamera.position.set(px, py, pz);
  orthoCamera.up.set(ux, uy, uz);
  orthoCamera.zoom = 1;
  orthoCamera.lookAt(tx, ty, tz);
  updateOrthographicFrustum(orthoCamera, ctx.orthoHalfSize, ctx.aspect);

  perspCamera.position.set(px, py, pz);
  perspCamera.up.set(ux, uy, uz);
  perspCamera.zoom = 1;
  perspCamera.aspect = ctx.aspect;
  perspCamera.lookAt(tx, ty, tz);
  perspCamera.updateProjectionMatrix();

  controls.target.set(tx, ty, tz);
  controls.staticMoving = true;
  controls.update();
  controls.staticMoving = false;
}

/** Создаёт 3D-спрайт подписи кристаллографической оси (`a`, `b`, `c`) на базе `THREE.CanvasTexture`. */
function createAxisLabelSprite(
  axisLabel: 'a' | 'b' | 'c',
  color: string,
  worldScale: number,
): THREE.Sprite {
  const canvasSize = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvasSize;
  canvas.height = canvasSize;
  const ctx2d = canvas.getContext('2d');
  if (ctx2d !== null) {
    const center = canvasSize / 2;
    const radius = 52;
    ctx2d.clearRect(0, 0, canvasSize, canvasSize);
    ctx2d.beginPath();
    ctx2d.arc(center, center, radius, 0, Math.PI * 2);
    ctx2d.fillStyle = '#ffffff';
    ctx2d.fill();
    ctx2d.lineWidth = 9;
    ctx2d.strokeStyle = color;
    ctx2d.stroke();
    ctx2d.fillStyle = color;
    ctx2d.font =
      '700 64px ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.textBaseline = 'middle';
    ctx2d.fillText(axisLabel, center, center + 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.renderOrder = 10;
  sprite.scale.set(worldScale, worldScale, 1);
  return sprite;
}

/** Добавляет в `axesGroup` линию, конус-наконечник и спрайт подписи для одной оси `CrystallographicAxisSpec`. */
function appendAxisObjects(
  axesGroup: THREE.Group,
  spec: CrystallographicAxisSpec,
): void {
  const linePositions = new Float32Array([
    spec.start[0],
    spec.start[1],
    spec.start[2],
    spec.end[0],
    spec.end[1],
    spec.end[2],
  ]);
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(linePositions, 3),
  );
  const lineMaterial = new THREE.LineBasicMaterial({ color: spec.color });
  const line = new THREE.Line(lineGeometry, lineMaterial);
  axesGroup.add(line);

  const positiveAxisLength = Math.max(
    Math.hypot(spec.end[0], spec.end[1], spec.end[2]),
    1,
  );
  const coneHeight = positiveAxisLength * 0.085;
  const coneRadius = coneHeight * 0.38;
  const coneGeometry = new THREE.ConeGeometry(coneRadius, coneHeight, 16);
  const coneMaterial = new THREE.MeshBasicMaterial({ color: spec.color });
  const coneMesh = new THREE.Mesh(coneGeometry, coneMaterial);
  coneMesh.position.set(spec.end[0], spec.end[1], spec.end[2]);
  const axisDir = new THREE.Vector3(
    spec.direction[0],
    spec.direction[1],
    spec.direction[2],
  ).normalize();
  coneMesh.quaternion.setFromUnitVectors(CONE_BASE_UP_AXIS, axisDir);
  axesGroup.add(coneMesh);

  const labelSprite = createAxisLabelSprite(
    spec.axis,
    spec.color,
    positiveAxisLength * 0.16,
  );
  labelSprite.position.set(
    spec.labelPosition[0],
    spec.labelPosition[1],
    spec.labelPosition[2],
  );
  axesGroup.add(labelSprite);
}

/** Освобождает все дочерние геометрии, материалы и `CanvasTexture` внутри группы кристаллографических осей. */
function disposeAxesGroupChildren(axesGroup: THREE.Group): void {
  for (const child of axesGroup.children) {
    if (child instanceof THREE.Sprite) {
      const spriteMat = child.material;
      if (spriteMat.map !== null) {
        spriteMat.map.dispose();
      }
      spriteMat.dispose();
    } else if (
      child instanceof THREE.Mesh ||
      child instanceof THREE.Line ||
      child instanceof THREE.LineSegments
    ) {
      child.geometry.dispose();
      if (Array.isArray(child.material)) {
        for (const mat of child.material) {
          mat.dispose();
        }
      } else {
        child.material.dispose();
      }
    }
  }
  axesGroup.clear();
}

/**
 * Интерактивный 3D-рендерер выпуклого многогранника кристалла на Three.js (`Z-up`).
 *
 * Отображает грани полиэдра Вульфа с плоским затенением, каркас рёбер, векторы внешних нормалей,
 * кристаллографические базисные оси `a, b, c`, контур активной грани и поддерживает свободное
 * трекбол-вращение (`TrackballControls`) без gimbal lock и двустороннюю подсветку через `THREE.Raycaster`.
 */
export function CrystalCanvas({
  mesh,
  poles,
  lattice,
  settings,
  highlight,
  cameraPreset,
  onHoverPole,
  onSelectPole,
  canvasRef,
  className,
}: CrystalCanvasProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneContextRef = useRef<CrystalSceneContext | null>(null);
  const triangleToPoleIndexRef = useRef<Int32Array>(new Int32Array(0));
  const lastHoveredRef = useRef<number | null>(null);
  const lastAppliedNonceRef = useRef<number | undefined>(undefined);

  // Актуальные ссылки на пропсы для обработчиков мыши, ResizeObserver и эффектов без пересоздания WebGL-сцены
  const onHoverPoleRef = useRef(onHoverPole);
  const onSelectPoleRef = useRef(onSelectPole);
  const selectedPoleIndexRef = useRef<number | null>(
    highlight.selectedPoleIndex,
  );
  const highlightRef = useRef<ViewerHighlightState>(highlight);
  const highlightEquivalentFormRef = useRef<boolean>(
    settings.highlightEquivalentForm,
  );
  const boundingRadiusRef = useRef<number>(mesh.boundingRadius);
  const cameraModeRef = useRef<CameraProjectionMode>(settings.cameraMode);
  const cameraPresetRef = useRef(cameraPreset);

  useEffect(() => {
    onHoverPoleRef.current = onHoverPole;
    onSelectPoleRef.current = onSelectPole;
    selectedPoleIndexRef.current = highlight.selectedPoleIndex;
    highlightRef.current = highlight;
    highlightEquivalentFormRef.current = settings.highlightEquivalentForm;
    boundingRadiusRef.current = mesh.boundingRadius;
    cameraModeRef.current = settings.cameraMode;
    cameraPresetRef.current = cameraPreset;
  }, [
    onHoverPole,
    onSelectPole,
    highlight,
    settings.highlightEquivalentForm,
    mesh.boundingRadius,
    settings.cameraMode,
    cameraPreset,
  ]);

  // 1. Инициализация WebGL-сцены, освещения, камер, TrackballControls, ResizeObserver и Raycaster
  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return undefined;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f8fafc');

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: false,
    });
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const domElement = renderer.domElement;
    domElement.className = 'block w-full h-full';
    domElement.style.cursor = 'grab';
    container.appendChild(domElement);

    // Трёхточечное + полусферическое освещение в правой системе Z-up
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 0.9);
    hemiLight.position.set(0, 0, 1);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 0.85);
    keyLight.position.set(6, 5, 8);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe2e8f0, 0.45);
    fillLight.position.set(-5, -6, -4);
    scene.add(fillLight);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.25);
    scene.add(ambientLight);

    // Стартовые размеры и камеры
    const initWidth = container.clientWidth > 0 ? container.clientWidth : 640;
    const initHeight =
      container.clientHeight > 0 ? container.clientHeight : 480;
    const initAspect = initWidth / initHeight;
    renderer.setSize(initWidth, initHeight, false);

    const initialPreset = cameraPresetRef.current;
    const initialView: CameraPresetView = initialPreset?.view ?? 'isometric';
    const initialPose = computeCameraPresetPose(
      initialView,
      boundingRadiusRef.current,
    );
    lastAppliedNonceRef.current = initialPreset?.nonce;

    const orthoCamera = new THREE.OrthographicCamera(
      -initialPose.orthoHalfSize * initAspect,
      initialPose.orthoHalfSize * initAspect,
      initialPose.orthoHalfSize,
      -initialPose.orthoHalfSize,
      CAMERA_NEAR,
      CAMERA_FAR,
    );
    const perspCamera = new THREE.PerspectiveCamera(
      PERSPECTIVE_FOV_DEG,
      initAspect,
      CAMERA_NEAR,
      CAMERA_FAR,
    );

    const initialCameraMode = cameraModeRef.current;
    const initialActiveCamera =
      initialCameraMode === 'perspective' ? perspCamera : orthoCamera;

    const controls = new TrackballControls(initialActiveCamera, domElement);
    controls.rotateSpeed = TRACKBALL_ROTATE_SPEED;
    controls.zoomSpeed = TRACKBALL_ZOOM_SPEED;
    controls.panSpeed = TRACKBALL_PAN_SPEED;
    controls.noZoom = false;
    controls.noPan = false;
    controls.staticMoving = false;
    controls.dynamicDampingFactor = TRACKBALL_DAMPING_FACTOR;
    controls.minDistance = CONTROLS_MIN_DISTANCE;
    controls.maxDistance = CONTROLS_MAX_DISTANCE;
    controls.handleResize();

    // Объекты геометрии кристалла, рёбер, нормалей, контура выделения и осей
    const crystalMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.04,
      flatShading: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const crystalMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      crystalMaterial,
    );
    scene.add(crystalMesh);

    const edgesMaterial = new THREE.LineBasicMaterial({
      color: '#1e293b',
      transparent: true,
      opacity: 0.78,
    });
    const edgesLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      edgesMaterial,
    );
    edgesLines.renderOrder = 1;
    scene.add(edgesLines);

    const normalsMaterial = new THREE.LineBasicMaterial({
      color: '#0284c7',
    });
    const normalsLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      normalsMaterial,
    );
    normalsLines.renderOrder = 2;
    scene.add(normalsLines);

    const outlineMaterial = new THREE.LineBasicMaterial({
      color: '#f59e0b',
    });
    const outlineLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      outlineMaterial,
    );
    outlineLines.renderOrder = 3;
    outlineLines.visible = false;
    scene.add(outlineLines);

    const axesGroup = new THREE.Group();
    scene.add(axesGroup);

    const ctx: CrystalSceneContext = {
      scene,
      renderer,
      orthoCamera,
      perspCamera,
      controls,
      crystalMesh,
      crystalMaterial,
      edgesLines,
      normalsLines,
      outlineLines,
      axesGroup,
      cameraMode: initialCameraMode,
      orthoHalfSize: initialPose.orthoHalfSize,
      aspect: initAspect,
    };

    applyCameraPresetPose(ctx, initialPose);
    sceneContextRef.current = ctx;

    const renderActiveCamera = (): void => {
      const activeCam =
        ctx.cameraMode === 'perspective' ? ctx.perspCamera : ctx.orthoCamera;
      ctx.renderer.render(ctx.scene, activeCam);
    };

    // Отслеживание размеров контейнера и позиции холста для TrackballControls
    const syncContainerSize = (rawWidth: number, rawHeight: number): void => {
      if (rawWidth <= 0 || rawHeight <= 0) {
        return;
      }
      const w = Math.max(1, Math.round(rawWidth));
      const h = Math.max(1, Math.round(rawHeight));
      const nextAspect = w / h;
      ctx.aspect = nextAspect;
      ctx.renderer.setSize(w, h, false);
      ctx.perspCamera.aspect = nextAspect;
      ctx.perspCamera.updateProjectionMatrix();
      updateOrthographicFrustum(ctx.orthoCamera, ctx.orthoHalfSize, nextAspect);
      ctx.controls.handleResize();
      renderActiveCamera();
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver((entries) => {
            const entry = entries[0];
            if (entry === undefined) {
              return;
            }
            syncContainerSize(
              entry.contentRect.width,
              entry.contentRect.height,
            );
          })
        : null;
    resizeObserver?.observe(container);

    const handleControlsResize = (): void => {
      ctx.controls.handleResize();
    };
    window.addEventListener('resize', handleControlsResize);
    window.addEventListener('scroll', handleControlsResize, {
      passive: true,
      capture: true,
    });

    // Raycaster и обработчики мыши / указателя
    const raycaster = new THREE.Raycaster();
    const ndcPointer = new THREE.Vector2();
    let isPointerDown = false;
    let pointerDownX = 0;
    let pointerDownY = 0;
    let pointerDownButton = -1;

    const raycastPoleIndex = (
      clientX: number,
      clientY: number,
    ): number | null => {
      if (!ctx.crystalMesh.visible) {
        return null;
      }
      const rect = domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return null;
      }
      ndcPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      ndcPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      const activeCam =
        ctx.cameraMode === 'perspective' ? ctx.perspCamera : ctx.orthoCamera;
      raycaster.setFromCamera(ndcPointer, activeCam);
      const hits = raycaster.intersectObject(ctx.crystalMesh, false);
      const hit = hits[0];
      const triToPole = triangleToPoleIndexRef.current;
      const poleIndex =
        hit !== undefined &&
        typeof hit.faceIndex === 'number' &&
        hit.faceIndex >= 0 &&
        hit.faceIndex < triToPole.length
          ? triToPole[hit.faceIndex]
          : -1;
      return poleIndex >= 0 ? poleIndex : null;
    };

    const handlePointerDown = (e: PointerEvent): void => {
      isPointerDown = true;
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
      pointerDownButton = e.button;
      if (e.button === 0) {
        domElement.style.cursor = 'grabbing';
      }
    };

    const handlePointerMove = (e: PointerEvent): void => {
      if (e.buttons !== 0) {
        return;
      }
      isPointerDown = false;
      const nextPole = raycastPoleIndex(e.clientX, e.clientY);
      domElement.style.cursor = nextPole !== null ? 'pointer' : 'grab';
      if (nextPole !== lastHoveredRef.current) {
        lastHoveredRef.current = nextPole;
        onHoverPoleRef.current?.(nextPole);
      }
    };

    const handlePointerUp = (e: PointerEvent): void => {
      const wasDown = isPointerDown;
      const startX = pointerDownX;
      const startY = pointerDownY;
      const startButton = pointerDownButton;
      isPointerDown = false;
      pointerDownButton = -1;
      if (wasDown && startButton === 0 && e.button === 0) {
        const deltaPx = Math.hypot(e.clientX - startX, e.clientY - startY);
        if (deltaPx < CLICK_DRAG_THRESHOLD_PX) {
          const clickedPole = raycastPoleIndex(e.clientX, e.clientY);
          const currentSelected = selectedPoleIndexRef.current;
          onSelectPoleRef.current?.(
            clickedPole === currentSelected ? null : clickedPole,
          );
          domElement.style.cursor = clickedPole !== null ? 'pointer' : 'grab';
          return;
        }
      }
      const hoveredPole = raycastPoleIndex(e.clientX, e.clientY);
      domElement.style.cursor = hoveredPole !== null ? 'pointer' : 'grab';
      if (hoveredPole !== lastHoveredRef.current) {
        lastHoveredRef.current = hoveredPole;
        onHoverPoleRef.current?.(hoveredPole);
      }
    };

    const handlePointerLeave = (): void => {
      isPointerDown = false;
      pointerDownButton = -1;
      domElement.style.cursor = 'grab';
      if (lastHoveredRef.current !== null) {
        lastHoveredRef.current = null;
        onHoverPoleRef.current?.(null);
      }
    };

    domElement.addEventListener('pointerdown', handlePointerDown);
    domElement.addEventListener('pointermove', handlePointerMove);
    domElement.addEventListener('pointerup', handlePointerUp);
    domElement.addEventListener('pointerleave', handlePointerLeave);
    domElement.addEventListener('pointercancel', handlePointerLeave);

    let animationFrameId = 0;
    const animate = (): void => {
      animationFrameId = window.requestAnimationFrame(animate);
      ctx.controls.update();
      renderActiveCamera();
    };
    animationFrameId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', handleControlsResize);
      window.removeEventListener('scroll', handleControlsResize, true);
      domElement.removeEventListener('pointerdown', handlePointerDown);
      domElement.removeEventListener('pointermove', handlePointerMove);
      domElement.removeEventListener('pointerup', handlePointerUp);
      domElement.removeEventListener('pointerleave', handlePointerLeave);
      domElement.removeEventListener('pointercancel', handlePointerLeave);
      controls.dispose();
      disposeAxesGroupChildren(axesGroup);
      crystalMesh.geometry.dispose();
      crystalMaterial.dispose();
      edgesLines.geometry.dispose();
      edgesMaterial.dispose();
      normalsLines.geometry.dispose();
      normalsMaterial.dispose();
      outlineLines.geometry.dispose();
      outlineMaterial.dispose();
      renderer.dispose();
      if (domElement.parentNode === container) {
        container.removeChild(domElement);
      }
      sceneContextRef.current = null;
      lastAppliedNonceRef.current = undefined;
      lastHoveredRef.current = null;
    };
  }, []);

  // 2. Привязка внешнего canvasRef к renderer.domElement при монтировании и обнуление при размонтировании
  useEffect(() => {
    const ctx = sceneContextRef.current;
    if (ctx === null || !canvasRef) {
      return undefined;
    }
    assignCanvasRef(canvasRef, ctx.renderer.domElement);
    return () => {
      assignCanvasRef(canvasRef, null);
    };
  }, [canvasRef]);

  // 3. Построение буферов геометрии меша, рёбер, внешних нормалей и таблицы Raycaster
  useEffect(() => {
    const ctx = sceneContextRef.current;
    if (ctx === null) {
      return;
    }
    const buffers = buildCrystalGeometryBuffers(mesh, poles);
    triangleToPoleIndexRef.current = buffers.triangleToPoleIndex;

    const prevCrystalGeo = ctx.crystalMesh.geometry;
    const nextCrystalGeo = new THREE.BufferGeometry();
    if (buffers.triangleCount > 0) {
      const initialColors = buildFaceColorBuffer(
        mesh,
        poles,
        highlightRef.current,
        highlightEquivalentFormRef.current,
      );
      nextCrystalGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(buffers.positions, 3),
      );
      nextCrystalGeo.setAttribute(
        'normal',
        new THREE.BufferAttribute(buffers.normals, 3),
      );
      nextCrystalGeo.setAttribute(
        'color',
        new THREE.BufferAttribute(initialColors, 3),
      );
      nextCrystalGeo.computeBoundingSphere();
    }
    ctx.crystalMesh.geometry = nextCrystalGeo;
    ctx.crystalMesh.visible = buffers.triangleCount > 0;
    prevCrystalGeo.dispose();

    const prevEdgesGeo = ctx.edgesLines.geometry;
    const nextEdgesGeo = new THREE.BufferGeometry();
    if (buffers.edgePositions.length > 0) {
      nextEdgesGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(buffers.edgePositions, 3),
      );
    }
    ctx.edgesLines.geometry = nextEdgesGeo;
    prevEdgesGeo.dispose();

    const prevNormalsGeo = ctx.normalsLines.geometry;
    const nextNormalsGeo = new THREE.BufferGeometry();
    if (buffers.normalPositions.length > 0) {
      nextNormalsGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(buffers.normalPositions, 3),
      );
    }
    ctx.normalsLines.geometry = nextNormalsGeo;
    prevNormalsGeo.dispose();
  }, [mesh, poles]);

  // 4. Мгновенное обновление буфера цветов граней и контура активной грани при подсветке
  useEffect(() => {
    const ctx = sceneContextRef.current;
    if (ctx === null) {
      return;
    }
    const colors = buildFaceColorBuffer(
      mesh,
      poles,
      highlight,
      settings.highlightEquivalentForm,
    );
    const crystalGeo = ctx.crystalMesh.geometry;
    const colorAttr = crystalGeo.getAttribute('color');
    if (
      colorAttr instanceof THREE.BufferAttribute &&
      colorAttr.array.length === colors.length
    ) {
      colorAttr.array.set(colors);
      colorAttr.needsUpdate = true;
    } else if (colors.length > 0) {
      crystalGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }

    const activePoleIndex =
      highlight.hoveredPoleIndex ?? highlight.selectedPoleIndex;
    const activeFaceIndex =
      activePoleIndex !== null
        ? (poles[activePoleIndex]?.faceIndex ?? null)
        : null;
    const outlinePositions = buildFaceOutlinePositions(mesh, activeFaceIndex);
    const prevOutlineGeo = ctx.outlineLines.geometry;
    const nextOutlineGeo = new THREE.BufferGeometry();
    if (outlinePositions.length > 0) {
      nextOutlineGeo.setAttribute(
        'position',
        new THREE.BufferAttribute(outlinePositions, 3),
      );
    }
    ctx.outlineLines.geometry = nextOutlineGeo;
    ctx.outlineLines.visible = outlinePositions.length > 0;
    prevOutlineGeo.dispose();
  }, [mesh, poles, highlight, settings.highlightEquivalentForm]);

  // 5. Прозрачность граней, двусторонний рендер открытых форм и видимость рёбер/нормалей
  useEffect(() => {
    const ctx = sceneContextRef.current;
    if (ctx === null) {
      return;
    }
    const { crystalMaterial, edgesLines, normalsLines } = ctx;
    crystalMaterial.transparent = settings.transparentFaces;
    crystalMaterial.opacity = settings.transparentFaces
      ? Math.min(1, Math.max(0.15, settings.faceOpacity))
      : 1;
    crystalMaterial.depthWrite = !settings.transparentFaces;
    crystalMaterial.side =
      !mesh.isClosed || settings.transparentFaces
        ? THREE.DoubleSide
        : THREE.FrontSide;
    crystalMaterial.needsUpdate = true;
    edgesLines.visible = settings.showEdges;
    normalsLines.visible = settings.showFaceNormals;
  }, [
    mesh.isClosed,
    settings.transparentFaces,
    settings.faceOpacity,
    settings.showEdges,
    settings.showFaceNormals,
  ]);

  // 6а. Построение геометрии и спрайтов кристаллографических осей a, b, c (единичный масштаб)
  useEffect(() => {
    const ctx = sceneContextRef.current;
    if (ctx === null) {
      return;
    }
    disposeAxesGroupChildren(ctx.axesGroup);
    ctx.axesGroup.visible = settings.showAxes;
    if (!settings.showAxes) {
      return;
    }
    const axisSpecs = buildCrystallographicAxes(lattice, 1);
    for (const spec of axisSpecs) {
      appendAxisObjects(ctx.axesGroup, spec);
    }
    ctx.axesGroup.scale.setScalar(Math.max(boundingRadiusRef.current, 1));
  }, [lattice, settings.showAxes]);

  // 6б. Плавное масштабирование осей по текущему радиусу кристалла без пересоздания геометрии и текстур
  useEffect(() => {
    const ctx = sceneContextRef.current;
    if (ctx === null) {
      return;
    }
    ctx.axesGroup.scale.setScalar(Math.max(mesh.boundingRadius, 1));
  }, [mesh.boundingRadius]);

  // 7. Бесшовное переключение проекции камеры orthographic ↔ perspective
  useEffect(() => {
    const ctx = sceneContextRef.current;
    if (ctx === null || ctx.cameraMode === settings.cameraMode) {
      return;
    }
    const { orthoCamera, perspCamera, controls } = ctx;
    const target = controls.target;
    const tanHalfFov = Math.tan(
      THREE.MathUtils.degToRad(perspCamera.fov / 2),
    );

    if (settings.cameraMode === 'perspective') {
      const safeZoom = Math.max(orthoCamera.zoom, MIN_ORTHO_ZOOM);
      const effectiveHalfSize = ctx.orthoHalfSize / safeZoom;
      const offset = orthoCamera.position.clone().sub(target);
      const offsetLen = offset.length();
      const viewDir =
        offsetLen > 1e-6
          ? offset.divideScalar(offsetLen)
          : new THREE.Vector3(0, 0, 1);
      const syncedDistance = THREE.MathUtils.clamp(
        effectiveHalfSize / tanHalfFov,
        CONTROLS_MIN_DISTANCE,
        CONTROLS_MAX_DISTANCE,
      );

      ctx.orthoHalfSize = effectiveHalfSize;
      orthoCamera.zoom = 1;
      orthoCamera.position.copy(target).addScaledVector(viewDir, syncedDistance);
      updateOrthographicFrustum(orthoCamera, ctx.orthoHalfSize, ctx.aspect);

      perspCamera.position.copy(orthoCamera.position);
      perspCamera.up.copy(orthoCamera.up);
      perspCamera.quaternion.copy(orthoCamera.quaternion);
      perspCamera.zoom = 1;
      perspCamera.aspect = ctx.aspect;
      perspCamera.lookAt(target);
      perspCamera.updateProjectionMatrix();

      ctx.cameraMode = 'perspective';
      controls.object = perspCamera;
    } else {
      const distance = Math.max(
        perspCamera.position.distanceTo(target),
        CONTROLS_MIN_DISTANCE,
      );
      ctx.orthoHalfSize = distance * tanHalfFov;

      orthoCamera.position.copy(perspCamera.position);
      orthoCamera.up.copy(perspCamera.up);
      orthoCamera.quaternion.copy(perspCamera.quaternion);
      orthoCamera.zoom = 1;
      orthoCamera.lookAt(target);
      updateOrthographicFrustum(orthoCamera, ctx.orthoHalfSize, ctx.aspect);

      ctx.cameraMode = 'orthographic';
      controls.object = orthoCamera;
    }

    controls.handleResize();
    controls.update();
  }, [settings.cameraMode]);

  // 8. Применение предустановленного ракурса камеры по изменению cameraPreset.nonce
  useEffect(() => {
    const ctx = sceneContextRef.current;
    if (ctx === null || cameraPreset === undefined) {
      return;
    }
    if (lastAppliedNonceRef.current === cameraPreset.nonce) {
      return;
    }
    lastAppliedNonceRef.current = cameraPreset.nonce;
    const pose = computeCameraPresetPose(
      cameraPreset.view,
      boundingRadiusRef.current,
    );
    applyCameraPresetPose(ctx, pose);
  }, [cameraPreset]);

  const rootClassName = className
    ? `relative w-full h-full min-h-[280px] overflow-hidden select-none ${className}`
    : 'relative w-full h-full min-h-[280px] overflow-hidden select-none';

  return (
    <div className={rootClassName}>
      <div ref={containerRef} className="w-full h-full" />
      {mesh.faces.length === 0 && (
        <div
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-50/65 px-4 text-center"
          role="status"
        >
          <span className="rounded-lg border border-slate-200/90 bg-white/85 px-3.5 py-2 text-sm font-medium text-slate-600 shadow-xs backdrop-blur-xs">
            Нет видимых граней для отображения
          </span>
        </div>
      )}
    </div>
  );
}