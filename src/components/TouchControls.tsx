import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Binoculars,
  Camera,
  ChevronUp,
  Crosshair,
  OctagonAlert,
  Volume2,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { ANIMALS } from '../data/animals';
import { AnimalId, GameMode, RangerToolId } from '../types/game';

interface TouchControlsProps {
  visible?: boolean;
  mode: GameMode;
  animalId: AnimalId;
  isDiving: boolean;
  equippedTool?: RangerToolId;
  telephotoZoomed?: boolean;
  jumpCooldown?: number;
  onMove: (x: number, z: number, sprint: boolean) => void;
  onBrake?: (braking: boolean) => void;
  onJump?: () => void;
  onPrimary: () => void;
  onSecondary: () => void;
  onCall: () => void;
}

export function TouchControls({
  visible = true,
  mode,
  animalId,
  isDiving,
  equippedTool = 'dart',
  telephotoZoomed = false,
  jumpCooldown = 0,
  onMove,
  onBrake,
  onJump,
  onPrimary,
  onSecondary,
  onCall,
}: TouchControlsProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [sprint, setSprint] = useState(false);
  const [braking, setBraking] = useState(false);
  const [heldDir, setHeldDir] = useState<{ x: number; z: number } | null>(null);
  const activePointer = useRef<number | null>(null);
  const cfg = ANIMALS[animalId];
  const isExpedition = mode === 'jungle_expedition';

  if (!visible) return null;

  const updateStick = (clientX: number, clientY: number, isSprinting: boolean) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnob({ x: dx, y: dy });
    onMove(-dx / maxR, -dy / maxR, isSprinting);
  };

  const resetStick = () => {
    activePointer.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0, sprint);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    activePointer.current = e.pointerId;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY, sprint);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (activePointer.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY, sprint);
  };

  const startDirHold = (x: number, z: number) => (e: React.PointerEvent) => {
    e.stopPropagation();
    setHeldDir({ x, z });
    onMove(x, z, sprint);
  };

  const stopDirHold = (e: React.PointerEvent) => {
    e.stopPropagation();
    setHeldDir(null);
    onMove(0, 0, sprint);
  };

  const primaryLabel = isExpedition
    ? 'Snap'
    : mode === 'ranger_patrol'
      ? equippedTool === 'binoculars'
        ? 'Scan'
        : equippedTool === 'camera'
          ? 'Snap'
          : 'Dart'
      : cfg.primaryAbility.name.split(' ')[1] || cfg.primaryAbility.name;

  const secondaryLabel = isExpedition
    ? telephotoZoomed
      ? '1× Lens'
      : '2.2× Zoom'
    : animalId === 'indus_dolphin'
      ? isDiving
        ? 'Surface'
        : 'Deep Dive'
      : cfg.secondaryAbility.name;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex items-end justify-between px-3 sm:bottom-4 sm:px-5">
      {/* Left Cluster: Virtual Joystick + Holdable Steer/Drive Buttons (Mobile & Laptop friendly) */}
      <div className="pointer-events-auto flex items-end gap-2">
        <div
          ref={padRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={resetStick}
          onPointerCancel={resetStick}
          className="relative h-24 w-24 touch-none rounded-full border border-white/25 bg-slate-950/80 shadow-lg sm:h-28 sm:w-28"
          aria-label={isExpedition ? 'Drive and steer joystick' : 'Movement joystick'}
        >
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-[9px] font-bold text-slate-500">
            <span className="absolute top-1.5">▲</span>
            <span className="absolute bottom-1.5">▼</span>
            <span className="absolute left-2">◀</span>
            <span className="absolute right-2">▶</span>
          </div>
          <div
            className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-emerald-300/70 bg-emerald-500/85 shadow-lg sm:h-11 sm:w-11"
            style={{
              transform: `translate(calc(-50% + ${knob.x}px), calc(-50% + ${knob.y}px))`,
            }}
          />
        </div>

        {/* Flexible Quick-Hold Drive/Steer Pad for phones, tablets, & laptop mouse/touchscreen */}
        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-white/15 bg-slate-950/80 p-1.5 shadow-lg">
          <div />
          <button
            type="button"
            onPointerDown={startDirHold(0, 1)}
            onPointerUp={stopDirHold}
            onPointerLeave={stopDirHold}
            onPointerCancel={stopDirHold}
            aria-label={isExpedition ? 'Drive Forward' : 'Move Forward'}
            className={`flex h-9 w-9 touch-none items-center justify-center rounded-xl border text-xs font-bold ${
              heldDir?.z === 1
                ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                : 'border-white/15 bg-slate-900 text-slate-100 hover:border-emerald-400/50'
            }`}
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <div />
          <button
            type="button"
            onPointerDown={startDirHold(1, isExpedition ? 0.65 : 0)}
            onPointerUp={stopDirHold}
            onPointerLeave={stopDirHold}
            onPointerCancel={stopDirHold}
            aria-label={isExpedition ? 'Steer Left' : 'Move Left'}
            className={`flex h-9 w-9 touch-none items-center justify-center rounded-xl border text-xs font-bold ${
              heldDir?.x === 1
                ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                : 'border-white/15 bg-slate-900 text-slate-100 hover:border-emerald-400/50'
            }`}
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onPointerDown={startDirHold(0, -1)}
            onPointerUp={stopDirHold}
            onPointerLeave={stopDirHold}
            onPointerCancel={stopDirHold}
            aria-label={isExpedition ? 'Reverse' : 'Move Back'}
            className={`flex h-9 w-9 touch-none items-center justify-center rounded-xl border text-xs font-bold ${
              heldDir?.z === -1
                ? 'border-amber-300 bg-amber-400 text-slate-950'
                : 'border-white/15 bg-slate-900 text-slate-100 hover:border-amber-400/50'
            }`}
          >
            <ArrowDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            onPointerDown={startDirHold(-1, isExpedition ? 0.65 : 0)}
            onPointerUp={stopDirHold}
            onPointerLeave={stopDirHold}
            onPointerCancel={stopDirHold}
            aria-label={isExpedition ? 'Steer Right' : 'Move Right'}
            className={`flex h-9 w-9 touch-none items-center justify-center rounded-xl border text-xs font-bold ${
              heldDir?.x === -1
                ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                : 'border-white/15 bg-slate-900 text-slate-100 hover:border-emerald-400/50'
            }`}
          >
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Right Cluster: Jump, Horn, Brake / Sprint, Zoom, Snap / Ability */}
      <div className="pointer-events-auto flex flex-col items-end gap-1.5 sm:gap-2">
        <div className="flex flex-wrap justify-end gap-1.5">
          {isExpedition && onJump && (
            <button
              type="button"
              onClick={onJump}
              disabled={jumpCooldown > 0}
              aria-label="Jump Vehicle"
              className={`flex h-10 items-center gap-1 rounded-full border px-3 text-xs font-extrabold shadow-lg active:scale-95 sm:h-11 sm:px-3.5 ${
                jumpCooldown > 0
                  ? 'border-white/15 bg-slate-900/80 text-slate-400'
                  : 'border-emerald-300/75 bg-emerald-500 text-slate-950 hover:bg-emerald-400'
              }`}
            >
              <ChevronUp className="h-4 w-4" />
              <span className="tabular-nums">
                {jumpCooldown > 0 ? `${jumpCooldown.toFixed(1)}s` : 'Jump'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onCall}
            className="flex h-10 items-center gap-1 rounded-full border border-white/20 bg-slate-950/85 px-2.5 text-xs font-semibold text-amber-300 active:scale-95 sm:h-11 sm:px-3"
            aria-label={isExpedition ? 'Vehicle Horn' : 'Animal Call'}
          >
            <Volume2 className="h-4 w-4" />
            {isExpedition && <span className="hidden xs:inline sm:inline">Horn</span>}
          </button>

          {isExpedition ? (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                setBraking(true);
                onBrake?.(true);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                setBraking(false);
                onBrake?.(false);
              }}
              onPointerLeave={() => {
                setBraking(false);
                onBrake?.(false);
              }}
              onPointerCancel={() => {
                setBraking(false);
                onBrake?.(false);
              }}
              className={`flex h-10 touch-none items-center gap-1 rounded-full border px-3 text-xs font-semibold sm:h-11 sm:px-3.5 ${
                braking
                  ? 'border-rose-300 bg-rose-500 text-white'
                  : 'border-white/20 bg-slate-950/85 text-rose-200'
              }`}
            >
              <OctagonAlert className="h-4 w-4" />
              <span>Brake</span>
            </button>
          ) : (
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                setSprint(true);
                onMove(0, 0, true);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                setSprint(false);
                onMove(0, 0, false);
              }}
              onPointerLeave={() => {
                setSprint(false);
                onMove(0, 0, false);
              }}
              onPointerCancel={() => {
                setSprint(false);
                onMove(0, 0, false);
              }}
              className={`flex h-10 touch-none items-center gap-1 rounded-full border px-3 text-xs font-semibold sm:h-11 sm:px-3.5 ${
                sprint
                  ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                  : 'border-white/20 bg-slate-950/80 text-white'
              }`}
            >
              <Zap className="h-4 w-4" />
              <span>Sprint</span>
            </button>
          )}
        </div>

        <div className="flex gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onSecondary}
            className={`flex h-11 items-center gap-1 rounded-full border px-3 text-xs font-semibold shadow-lg active:scale-95 sm:h-12 sm:px-4 ${
              isDiving || (isExpedition && telephotoZoomed)
                ? 'border-sky-300 bg-sky-500 text-slate-950'
                : 'border-amber-300/40 bg-slate-950/85 text-amber-200'
            }`}
          >
            {isExpedition ? (
              <ZoomIn className="h-4 w-4" />
            ) : (
              animalId === 'indus_dolphin' && !isDiving && <ArrowDown className="h-4 w-4" />
            )}
            <span>{secondaryLabel}</span>
          </button>

          <button
            type="button"
            onClick={onPrimary}
            className={`flex h-11 items-center gap-1 rounded-full border px-3.5 text-xs font-bold text-white shadow-lg active:scale-95 sm:h-12 sm:px-4 ${
              isExpedition || (mode === 'ranger_patrol' && equippedTool === 'camera')
                ? 'border-sky-300/70 bg-sky-600/95'
                : mode === 'ranger_patrol' && equippedTool === 'binoculars'
                  ? 'border-amber-300/70 bg-amber-600/95'
                  : 'border-emerald-300/60 bg-emerald-600/90'
            }`}
          >
            {isExpedition || (mode === 'ranger_patrol' && equippedTool === 'camera') ? (
              <Camera className="h-4 w-4" />
            ) : mode === 'ranger_patrol' && equippedTool === 'binoculars' ? (
              <Binoculars className="h-4 w-4" />
            ) : mode === 'ranger_patrol' ? (
              <Crosshair className="h-4 w-4" />
            ) : (
              <ArrowUp className="h-4 w-4" />
            )}
            <span>{primaryLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
