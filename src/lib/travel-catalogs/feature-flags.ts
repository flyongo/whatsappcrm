import { NextResponse } from 'next/server';

export const PROHIBITED_LEGACY_CATALOG_ID = '643257817184779';

export interface TravelCatalogFeatureState {
  moduleEnabled: boolean;
  liveWriteEnabled: boolean;
  globalEmergencyStop: boolean;
  accountEnabled: boolean;
  accountPaused: boolean;
  catalogPaused: boolean;
  canRead: boolean;
  canWriteLocal: boolean;
  canExecuteLiveMetaWrite: boolean;
  reason?: string;
}

export interface RuntimeFlagContext {
  accountEnabled?: boolean;
  accountPaused?: boolean;
  catalogPaused?: boolean;
  role?: string | null;
}

const WRITE_ALLOWED_ROLES = new Set(['owner', 'admin', 'manager', 'editor']);
const LIVE_META_ALLOWED_ROLES = new Set(['owner', 'admin']);

export function isServerModuleEnabled(): boolean {
  return process.env.META_TRAVEL_CATALOGS_ENABLED === 'true';
}

export function isLiveMetaWriteEnabled(): boolean {
  return (
    isServerModuleEnabled() &&
    process.env.META_TRAVEL_CATALOGS_LIVE_WRITE_ENABLED === 'true'
  );
}

export function isGlobalEmergencyStopActive(): boolean {
  return process.env.META_TRAVEL_CATALOGS_EMERGENCY_STOP === 'true';
}

export function evaluateTravelCatalogAccess(
  ctx: RuntimeFlagContext = {}
): TravelCatalogFeatureState {
  const moduleEnabled = isServerModuleEnabled();
  const liveWriteEnabled = isLiveMetaWriteEnabled();
  const globalEmergencyStop = isGlobalEmergencyStopActive();
  const accountEnabled = ctx.accountEnabled ?? true;
  const accountPaused = ctx.accountPaused ?? false;
  const catalogPaused = ctx.catalogPaused ?? false;
  const role = (ctx.role || '').toLowerCase();

  if (!moduleEnabled) {
    return {
      moduleEnabled,
      liveWriteEnabled,
      globalEmergencyStop,
      accountEnabled,
      accountPaused,
      catalogPaused,
      canRead: false,
      canWriteLocal: false,
      canExecuteLiveMetaWrite: false,
      reason: 'Meta Travel Catalogs module is disabled on the server (META_TRAVEL_CATALOGS_ENABLED !== "true").',
    };
  }

  if (globalEmergencyStop) {
    return {
      moduleEnabled,
      liveWriteEnabled,
      globalEmergencyStop,
      accountEnabled,
      accountPaused,
      catalogPaused,
      canRead: true,
      canWriteLocal: false,
      canExecuteLiveMetaWrite: false,
      reason: 'Global emergency stop is active (META_TRAVEL_CATALOGS_EMERGENCY_STOP === "true").',
    };
  }

  if (!accountEnabled) {
    return {
      moduleEnabled,
      liveWriteEnabled,
      globalEmergencyStop,
      accountEnabled,
      accountPaused,
      catalogPaused,
      canRead: false,
      canWriteLocal: false,
      canExecuteLiveMetaWrite: false,
      reason: 'Meta Travel Catalogs is disabled for this account.',
    };
  }

  const hasLocalWriteRole = !role || WRITE_ALLOWED_ROLES.has(role);
  const hasLiveMetaRole = !role || LIVE_META_ALLOWED_ROLES.has(role);

  const canWriteLocal = !accountPaused && !catalogPaused && hasLocalWriteRole;
  const canExecuteLiveMetaWrite =
    canWriteLocal && liveWriteEnabled && hasLiveMetaRole;

  let reason: string | undefined;
  if (accountPaused) {
    reason = 'Account-level synchronization pause is active.';
  } else if (catalogPaused) {
    reason = 'Catalog-level synchronization pause is active.';
  } else if (!hasLocalWriteRole) {
    reason = 'Current role does not have write permission for Travel Catalogs.';
  } else if (!liveWriteEnabled) {
    reason = 'Live Meta writes are disabled (META_TRAVEL_CATALOGS_LIVE_WRITE_ENABLED !== "true").';
  } else if (!hasLiveMetaRole) {
    reason = 'Only owner or admin roles may execute live Meta writes.';
  }

  return {
    moduleEnabled,
    liveWriteEnabled,
    globalEmergencyStop,
    accountEnabled,
    accountPaused,
    catalogPaused,
    canRead: true,
    canWriteLocal,
    canExecuteLiveMetaWrite,
    reason,
  };
}

export function assertModuleEnabledResponse(): NextResponse | null {
  if (!isServerModuleEnabled()) {
    return NextResponse.json(
      {
        error: 'Meta Travel Catalogs module is disabled on this server.',
        code: 'FEATURE_DISABLED',
      },
      { status: 403 }
    );
  }
  return null;
}

export function assertLocalWriteAllowedResponse(
  ctx: RuntimeFlagContext = {}
): NextResponse | null {
  const state = evaluateTravelCatalogAccess(ctx);
  if (!state.canRead) {
    return NextResponse.json(
      { error: state.reason || 'Module disabled', code: 'FEATURE_DISABLED' },
      { status: 403 }
    );
  }
  if (!state.canWriteLocal) {
    return NextResponse.json(
      {
        error: state.reason || 'Write operations are currently paused or forbidden.',
        code: state.globalEmergencyStop ? 'EMERGENCY_STOP' : 'WRITE_FORBIDDEN',
      },
      { status: 403 }
    );
  }
  return null;
}

export function isProhibitedLegacyCatalog(catalogId: string | null | undefined): boolean {
  return String(catalogId || '').trim() === PROHIBITED_LEGACY_CATALOG_ID;
}
