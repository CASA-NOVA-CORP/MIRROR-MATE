import { NativeModules, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

interface PackageScannerModule {
  setGuardedPackages(packages: string[]): Promise<void>;
  getInstalledPackages(): Promise<Array<{ packageName: string; appName: string }>>;
  isAccessibilityServiceEnabled(): Promise<boolean>;
  requestAccessibilityPermission(): Promise<void>;
}

interface GameGuardModule {
  updateBlockedAppsArray(packages: string[]): Promise<void>;
}

let PackageScannerNative: PackageScannerModule | null = null;
const { GameGuardModule } = NativeModules;

try {
  PackageScannerNative = NativeModules.PackageScanner as PackageScannerModule;
} catch {
  // Module not available - will use mock in packageScanner
  PackageScannerNative = null;
}

const PERMISSIONS_CACHE_KEY = '@mirror_mate:permissions_cache';
const CACHE_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
const DEBOUNCE_MS = 500; // 500ms debounce to prevent repeated firing
const PERIODIC_REFRESH_INTERVAL_MS = 30 * 1000; // 30 seconds - periodic refresh of blocked packages

interface CachedPermissions {
  packages: string[];
  timestamp: number;
}

// GOLDILOCKS DIRECTIVE: In-memory blockedPackages cache (Set<string>)
// This is the Join-side cache that gets updated via realtime kid_apps changes
const blockedPackagesCache: Map<string, Set<string>> = new Map();

// BOOTSTRAP GUARD: Track if we've ever synced a non-empty blocklist per kidId
// Prevents accidental self-wipe: if native has blocks but fetch returns empty, skip write
const hasSyncedNonEmptyBlocklist: Map<string, boolean> = new Map();

// Debounce guard: track last blocked package and timestamp
let lastBlockedPackage: string | null = null;
let lastBlockedTime: number = 0;

// Periodic refresh intervals: track active polling intervals per kidId
const periodicRefreshIntervals: Map<string, NodeJS.Timeout> = new Map();

export class AccessibilityService {
  /**
   * GOLDILOCKS DIRECTIVE: Get blocked packages from kid_apps.is_blocked (single source of truth)
   * Interrupt & Exit: Blocks apps where is_blocked = TRUE
   */
  static async getBlockedPackagesFromKidApps(kidId: string, useCache: boolean = true): Promise<string[]> {
    // Check in-memory cache first (fastest)
    if (useCache && blockedPackagesCache.has(kidId)) {
      const cached = blockedPackagesCache.get(kidId)!;
      return Array.from(cached);
    }

    // Check AsyncStorage cache (fallback)
    if (useCache) {
      try {
        const cached = await AsyncStorage.getItem(`${PERMISSIONS_CACHE_KEY}_${kidId}`);
        if (cached) {
          const parsed: CachedPermissions = JSON.parse(cached);
          const now = Date.now();
          if (now - parsed.timestamp < CACHE_EXPIRY_MS) {
            // Update in-memory cache
            blockedPackagesCache.set(kidId, new Set(parsed.packages));
            return parsed.packages;
          }
        }
      } catch (error) {
        console.error('Error reading permissions cache:', error);
      }
    }

    // Fetch from kid_apps (single source of truth)
    // GOLDILOCKS DIRECTIVE: Fetch all rows for kid, filter is_blocked in JS
    try {
      const { data, error } = await supabase
        .from('kid_apps')
        .select('package_name,is_blocked')
        .eq('kid_id', kidId);

      if (error) {
        console.error('Error fetching kid_apps:', error);
        return [];
      }

      // Build blocked set from rows where is_blocked = true
      const blocked = new Set(
        (data ?? []).filter(r => r.is_blocked).map(r => r.package_name).filter(Boolean)
      );
      const blockedCount = blocked.size;

      // Update in-memory cache
      blockedPackagesCache.set(kidId, blocked);
      
      // GOLDILOCKS DIRECTIVE: Log cache initialization
      if (!useCache || !blockedPackagesCache.has(kidId)) {
        console.log(`JOIN_BLOCKCACHE_INIT kid_id=${kidId} blockedCount=${blockedCount}`);
      }

      const blockedPackages = Array.from(blocked);

      // Cache the result in AsyncStorage
      try {
        await AsyncStorage.setItem(
          `${PERMISSIONS_CACHE_KEY}_${kidId}`,
          JSON.stringify({
            packages: blockedPackages,
            timestamp: Date.now(),
          })
        );
      } catch (cacheError) {
        console.error('Error caching permissions:', cacheError);
      }

      return blockedPackages;
    } catch (error) {
      console.error('Failed to get blocked packages from kid_apps:', error);
      return [];
    }
  }

  /**
   * K.I.S.S. DIRECTIVE: Update blockedPackages cache and sync to native module immediately
   * Called from MainScreen realtime listener when Supabase kid_apps changes
   * Native module maintains its own Set<String> for synchronous enforcement checks
   */
  static async updateBlockedCache(kidId: string, blockedPackages: Set<string>): Promise<void> {
    const blockedCount = blockedPackages.size;
    blockedPackagesCache.set(kidId, blockedPackages);
    
    // GOLDILOCKS DIRECTIVE: Log cache initialization/update
    console.log(`JOIN_BLOCKCACHE_INIT kid_id=${kidId} blockedCount=${blockedCount}`);
    
    // K.I.S.S.: Sync to native module immediately (native maintains its own Set for synchronous checks)
    await this.syncBlockedPackagesToNative(kidId, blockedPackages);
    
    // Also update AsyncStorage cache
    try {
      await AsyncStorage.setItem(
        `${PERMISSIONS_CACHE_KEY}_${kidId}`,
        JSON.stringify({
          packages: Array.from(blockedPackages),
          timestamp: Date.now(),
        })
      );
    } catch (error) {
      console.error('Error updating blocked cache:', error);
    }
  }

  /**
   * K.I.S.S. DIRECTIVE: Update single package in blockedPackages cache and sync to native immediately
   * Called from MainScreen realtime listener when Supabase kid_apps.is_blocked changes
   * Native module maintains its own Set<String> for synchronous enforcement checks
   */
  static async updateBlockedPackage(kidId: string, packageName: string, isBlocked: boolean): Promise<void> {
    let cache = blockedPackagesCache.get(kidId);
    if (!cache) {
      cache = new Set();
      blockedPackagesCache.set(kidId, cache);
    }

    const wasBlocked = cache.has(packageName);
    const blockedCount = cache.size;

    if (isBlocked) {
      cache.add(packageName);
    } else {
      cache.delete(packageName);
    }

    const newBlockedCount = cache.size;
    console.log(`JOIN_BLOCKCACHE_UPDATE pkg=${packageName} is_blocked=${isBlocked} blockedCount=${newBlockedCount}`);

    // K.I.S.S.: Sync to native module immediately (native maintains its own Set for synchronous checks)
    await this.syncBlockedPackagesToNative(kidId, cache);

    // Update AsyncStorage cache
    try {
      await AsyncStorage.setItem(
        `${PERMISSIONS_CACHE_KEY}_${kidId}`,
        JSON.stringify({
          packages: Array.from(cache),
          timestamp: Date.now(),
        })
      );
    } catch (error) {
      console.error('Error updating blocked package cache:', error);
    }
  }

  /**
   * K.I.S.S. DIRECTIVE: Native module maintains its own in-memory Set<String> for synchronous checks
   * This method is REMOVED - native code should check its own blockedPackages Set directly
   * JS side updates native via setGuardedPackages() when Supabase realtime updates arrive
   */

  /**
   * Check if package should be blocked (with debounce guard)
   * Prevents repeated firing for the same package within short time window
   */
  static shouldBlockPackage(packageName: string): boolean {
    const now = Date.now();
    
    // Debounce: if same package was blocked recently, skip
    if (lastBlockedPackage === packageName && (now - lastBlockedTime) < DEBOUNCE_MS) {
      return false; // Don't block again (debounce)
    }
    
    // Update debounce guard
    lastBlockedPackage = packageName;
    lastBlockedTime = now;
    
    return true; // Allow blocking
  }

  /**
   * Refresh blocked packages from Supabase and sync to native module
   * PERIODIC REFRESH: Re-fetches kid_apps for kid_id and updates cache
   * K.I.S.S.: Syncs to native module which maintains its own Set<String> for synchronous checks
   */
  static async refreshBlockedPackages(kidId: string): Promise<void> {
    if (Platform.OS !== 'android' || !PackageScannerNative) {
      return;
    }

    try {
      // Re-fetch from Supabase (bypass cache to get fresh data)
      const blockedPackages = await this.getBlockedPackagesFromKidApps(kidId, false);
      
      // Sync to native via private method
      const blockedSet = new Set(blockedPackages);
      await this.syncBlockedPackagesToNative(kidId, blockedSet);
    } catch (error) {
      console.error('Failed to refresh blocked packages:', error);
    }
  }

  /**
   * K.I.S.S. DIRECTIVE: Sync blocked packages from JS cache to native module
   * Native module maintains its own Set<String> for synchronous enforcement checks
   * This method is called when Supabase realtime updates arrive (via updateBlockedPackage/updateBlockedCache)
   * NEVER fetches Supabase - only syncs existing JS cache to native
   * 
   * NATIVE REQUIREMENT: Native Android must maintain HashSet<String> blockedPackages
   * and update it synchronously when setGuardedPackages() is called.
   */
  private static async syncBlockedPackagesToNative(kidId: string, blockedPackages: Set<string>): Promise<void> {
    if (Platform.OS !== 'android' || !PackageScannerNative) {
      return;
    }

    try {
      // Also include all browser packages (always blocked)
      const browserPackages = [
        'com.android.chrome',
        'com.chrome.browser',
        'org.mozilla.firefox',
        'org.mozilla.firefox_beta',
        'com.microsoft.emmx',
        'com.brave.browser',
        'com.opera.browser',
        'com.opera.browser.beta',
        'com.sec.android.app.sbrowser',
        'com.samsung.android.sbrowser',
        'com.vivaldi.browser',
        'com.duckduckgo.mobile.android',
        'com.cloudmosa.puffinFree',
        'com.uc.browser.en',
        'com.uc.browser.hd',
      ];

      const allBlockedPackages = [...new Set([...Array.from(blockedPackages), ...browserPackages])];
      
      // Log Set update: size + sample (first 5 packages)
      const sample = allBlockedPackages.slice(0, 5).join(',');
      console.log(`JOIN_NATIVE_SYNC_SET_UPDATE kid=${kidId} size=${allBlockedPackages.length} sample=[${sample}]`);
      
      // Success criteria log format: JS_UPDATE_ARRAY blocked_csv=...
      const blockedCsv = allBlockedPackages.join(',');
      console.log(`JS_UPDATE_ARRAY blocked_csv=${blockedCsv}`);
      
      // JOIN → NATIVE HANDOFF: Use GameGuardModule (authoritative writer) to update blocked_csv
      console.log('[JOIN] APPLYING BLOCKLIST TO NATIVE', allBlockedPackages);
      if (GameGuardModule?.updateBlockedAppsArray) {
        await GameGuardModule.updateBlockedAppsArray(allBlockedPackages);
      } else {
        console.error('[JOIN] GameGuardModule.updateBlockedAppsArray not available');
      }
    } catch (error) {
      console.error('Failed to sync blocked packages to native module:', error);
    }
  }

  /**
   * Sync blocked packages to native accessibility service
   * GOLDILOCKS DIRECTIVE: Uses kid_apps.is_blocked (single source of truth)
   * Silent Block Enforcement: Interrupt & Exit behavior
   * Note: Function name kept as 'syncGuardedPackages' for native module compatibility
   * K.I.S.S.: Fetches from Supabase only for initial sync, then relies on realtime updates
   * BOOTSTRAP GUARD: Prevents accidental self-wipe - skip empty write if native already has blocks
   */
  static async syncGuardedPackages(kidId: string, forceWrite: boolean = false): Promise<void> {
    if (Platform.OS !== 'android' || !PackageScannerNative) {
      return;
    }

    try {
      // Get blocked packages from kid_apps.is_blocked (bypass cache to get fresh data)
      // Block apps where is_blocked = TRUE
      const blockedPackages = await this.getBlockedPackagesFromKidApps(kidId, false);
      
      // BOOTSTRAP GUARD: Prevent accidental self-wipe
      // If fetch returns empty but we've previously synced non-empty blocks, skip write
      // UNLESS forceWrite is true (Host explicitly turned everything OFF via Realtime event)
      const hasSyncedBefore = hasSyncedNonEmptyBlocklist.get(kidId) || false;
      const isEmpty = blockedPackages.length === 0;
      
      if (isEmpty && hasSyncedBefore && !forceWrite) {
        console.log('[JOIN_BOOTSTRAP_GUARD] Skipping empty blocklist write - native may already have blocks');
        console.log('[JOIN_BOOTSTRAP_GUARD] If Host explicitly unblocked everything, this will be handled by Realtime event');
        return;
      }
      
      // Track if we've synced a non-empty blocklist
      if (!isEmpty) {
        hasSyncedNonEmptyBlocklist.set(kidId, true);
      }
      
      // Sync to native via private method
      const blockedSet = new Set(blockedPackages);
      await this.syncBlockedPackagesToNative(kidId, blockedSet);
    } catch (error) {
      console.error('Failed to sync blocked packages to accessibility service:', error);
    }
  }

  /**
   * Start periodic refresh of blocked packages from Supabase
   * PERIODIC REFRESH: Re-fetches kid_apps every PERIODIC_REFRESH_INTERVAL_MS
   * This ensures newly toggled blocks take effect without app restart
   * Call this when Join device enters silent mode (MainScreen mounts)
   */
  static startPeriodicRefresh(kidId: string): void {
    // Stop any existing polling for this kidId
    this.stopPeriodicRefresh(kidId);

    console.log(`[AccessibilityService] Starting periodic refresh for kid_id=${kidId} (interval=${PERIODIC_REFRESH_INTERVAL_MS}ms)`);

    // Initial refresh immediately
    this.refreshBlockedPackages(kidId).catch((error) => {
      console.error('[AccessibilityService] Initial refresh failed:', error);
    });

    // Set up periodic interval
    const interval = setInterval(() => {
      this.refreshBlockedPackages(kidId).catch((error) => {
        console.error('[AccessibilityService] Periodic refresh failed:', error);
      });
    }, PERIODIC_REFRESH_INTERVAL_MS);

    periodicRefreshIntervals.set(kidId, interval);
  }

  /**
   * Stop periodic refresh for a specific kidId
   * Call this when Join device exits silent mode or component unmounts
   */
  static stopPeriodicRefresh(kidId: string): void {
    const interval = periodicRefreshIntervals.get(kidId);
    if (interval) {
      clearInterval(interval);
      periodicRefreshIntervals.delete(kidId);
      console.log(`[AccessibilityService] Stopped periodic refresh for kid_id=${kidId}`);
    }
  }

  /**
   * Stop all periodic refresh intervals
   * Call this on app shutdown or when all Join devices disconnect
   */
  static stopAllPeriodicRefresh(): void {
    periodicRefreshIntervals.forEach((interval, kidId) => {
      clearInterval(interval);
      console.log(`[AccessibilityService] Stopped periodic refresh for kid_id=${kidId}`);
    });
    periodicRefreshIntervals.clear();
  }

  /**
   * Invalidate cached permissions for a kid
   * GOLDILOCKS DIRECTIVE: Clears both in-memory and AsyncStorage cache
   */
  static async invalidateCache(kidId: string): Promise<void> {
    try {
      // Clear in-memory cache
      blockedPackagesCache.delete(kidId);
      // Clear AsyncStorage cache
      await AsyncStorage.removeItem(`${PERMISSIONS_CACHE_KEY}_${kidId}`);
    } catch (error) {
      console.error('Error invalidating cache:', error);
    }
  }
}


