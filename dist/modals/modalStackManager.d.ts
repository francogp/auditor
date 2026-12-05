/**
 * src/modals/modalStackManager.ts
 *
 * Framework-agnostic O(1) LIFO modal stack manager with customizable z-index
 * allocation, instant active-top / simplification transfer, background
 * occlusion tracking, dismissal guards, customizable motion presets, and
 * two-phase exit animation handshakes.
 */
import { ModalMotionPreset } from "./modalMotionPresets.js";
import { ModalClearAllOptions, ModalCloseReason, ModalCloseResult, ModalEntryPatch, ModalLifecycleEventType, ModalLifecycleListener, ModalLookupOptions, ModalOpenOptions, ModalOpenResult, ModalSnapshotListener, ModalStackConfig, ModalStackController, ModalStackEntry, ModalStackSnapshot } from "./modalStackTypes.js";
import { ModalZLayerScale } from "./modalZLayers.js";
export declare class ModalStackManager<TModalKind extends string = string, TMeta = undefined> implements ModalStackController<TModalKind, TMeta> {
  readonly __v_skip?: boolean;
  private readonly zLayers;
  private readonly baseZIndex;
  private readonly stepZIndex;
  private readonly backdropOffset;
  private readonly contentOffset;
  private readonly ceilingZIndex;
  private readonly defaultDismissMode;
  private readonly defaultSingletonPolicy;
  private readonly defaultObscuresBackground;
  private readonly defaultMotionPreset;
  private readonly simplifyNonTop;
  private readonly animatedClose;
  private readonly holdClosingUntilFinalized;
  private readonly instantOnReducedMotion;
  private readonly openTimeoutMs;
  private readonly closeTimeoutMs;
  private isReducedMotionFn;
  private readonly uidFactory;
  private readonly timerDriver;
  private readonly onCeilingExceeded;
  private nextSlot;
  private readonly orderedUids;
  private readonly recordsByUid;
  private readonly uidsByKind;
  private readonly pendingGuardUids;
  private readonly closeWaitersByUid;
  private readonly snapshotListeners;
  private readonly lifecycleListeners;
  private cachedSnapshot;
  private cachedEntriesByUid;
  constructor(config?: ModalStackConfig<TModalKind>);
  getZLayers(): ModalZLayerScale;
  getDefaultMotionPreset(): ModalMotionPreset;
  setReducedMotionProvider(provider: (() => boolean) | undefined): void;
  getSnapshot(): ModalStackSnapshot<TModalKind, TMeta>;
  getByUid(modalUid: string): ModalStackEntry<TModalKind, TMeta> | undefined;
  hasUid(modalUid: string, options?: ModalLookupOptions): boolean;
  hasKind(kind: TModalKind, options?: ModalLookupOptions): boolean;
  getLatestByKind(kind: TModalKind, options?: ModalLookupOptions): ModalStackEntry<TModalKind, TMeta> | undefined;
  isActiveTop(modalUid: string): boolean;
  subscribe(listener: ModalSnapshotListener<TModalKind, TMeta>): () => void;
  on(eventType: ModalLifecycleEventType, listener: ModalLifecycleListener<TModalKind, TMeta>): () => void;
  tryOpen(options: ModalOpenOptions<TModalKind, TMeta>): ModalOpenResult<TModalKind, TMeta>;
  open(options: ModalOpenOptions<TModalKind, TMeta>): ModalStackEntry<TModalKind, TMeta>;
  updateEntry(modalUid: string, patch: ModalEntryPatch<TModalKind, TMeta>): ModalStackEntry<TModalKind, TMeta> | undefined;
  completeOpen(modalUid: string): boolean;
  bringToFront(modalUid: string): ModalStackEntry<TModalKind, TMeta> | undefined;
  requestClose(modalUid: string, reason?: ModalCloseReason): boolean;
  requestCloseAsync(modalUid: string, reason?: ModalCloseReason): Promise<boolean>;
  closeTop(reason?: ModalCloseReason): boolean;
  closeTopAsync(reason?: ModalCloseReason): Promise<boolean>;
  closeByKind(kind: TModalKind, reason?: ModalCloseReason): number;
  closeLatestByKind(kind: TModalKind, reason?: ModalCloseReason): boolean;
  finalizeClose(modalUid: string): boolean;
  forceClose(modalUid: string, reason?: ModalCloseReason): boolean;
  clearAll(options?: ModalClearAllOptions): void;
  waitForClose(modalUid: string): Promise<ModalCloseResult<TModalKind, TMeta>>;
  dispose(): void;
  private resolveSingletonOnOpen;
  private createModalRecord;
  private assignNextSlot;
  private applyComputedZIndex;
  private computeNextMonotonicBaseZ;
  private notifyCeilingIfNeeded;
  private evaluateCloseAttempt;
  private applyGuardVerdict;
  private beginClosingPhase;
  private shouldShortCircuitMotion;
  private registerRecord;
  private unregisterRecord;
  private collectActiveUidsByKind;
  private clearOpenTimer;
  private clearCloseTimer;
  private resolveCloseWaiters;
  private commitSnapshot;
  private computeSnapshot;
  private emitLifecycleEvent;
}
export declare function createModalStack<TModalKind extends string = string, TMeta = undefined>(config?: ModalStackConfig<TModalKind>): ModalStackManager<TModalKind, TMeta>;