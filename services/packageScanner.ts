import { Platform } from 'react-native';
import { NativeModules } from 'react-native';
import { supabase, KidApp } from './supabase';

// Browser package patterns
const BROWSER_PACKAGES = [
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

interface PackageInfo {
  packageName: string;
  appName: string; // This maps to app_label in the database
}

// Block State Probe result interface
export interface BlockStateProbeResult {
  serviceConnected: boolean;
  blockedSetSize: number;
  blockedSetSample: string[];
  lastEventPackageName: string | null;
  instagramBlocked: boolean;
}

// Native module interface
interface PackageScannerModule {
  getInstalledPackages(): Promise<PackageInfo[]>;
  isAccessibilityServiceEnabled(): Promise<boolean>;
  requestAccessibilityPermission(): Promise<void>;
  setGuardedPackages(packages: string[]): Promise<void>;
  getBlockStateProbe(): Promise<BlockStateProbeResult>;
}

// Get native module directly - no null dependency
function getPackageScannerModule(): PackageScannerModule | null {
  // DEBUG: Log available native modules
  const moduleKeys = Object.keys(NativeModules || {});
  console.log("NATIVE_MODULE_KEYS:", moduleKeys);
  
  const module = NativeModules.PackageScanner as PackageScannerModule | undefined;
  console.log("NATIVE_MODULE_RESOLVED: PackageScanner found:", !!module);
  
  return module || null;
}

export class PackageScannerService {
  static async scanInstalledPackages(): Promise<PackageInfo[]> {
    if (Platform.OS !== 'android') {
      return [];
    }

    try {
      const nativeModule = getPackageScannerModule();
      
      if (!nativeModule) {
        console.error("RAW_NATIVE_MODULE: PackageScanner module not found. Ensure native module is registered and app is rebuilt.");
        return [];
      }
      
      const packages = await nativeModule.getInstalledPackages();
      console.log("RAW_NATIVE_MODULE_COUNT:", packages?.length);
      console.log("RAW_NATIVE_MODULE_SAMPLE:", packages?.slice(0, 5));
      
      if (!packages || packages.length === 0) {
        console.error("RAW_NATIVE_MODULE: Native module returned empty array");
        return [];
      }
      
      return packages.map(pkg => ({
        packageName: pkg.packageName,
        appName: pkg.appName,
      }));
    } catch (error) {
      console.error('Package scan failed:', error);
      return [];
    }
  }

  static isBrowserPackage(packageName: string): boolean {
    return BROWSER_PACKAGES.some(browser => 
      packageName.toLowerCase().includes(browser.toLowerCase())
    );
  }

  // Scan guard: track if scan is in progress per kid_id
  private static scanInProgress = new Set<string>();

  /**
   * Resident App Scan - Populate Supabase with installed apps
   * UPSERT with deduplication by (kid_id, package_name)
   * SCAN GUARD: Only fires once per pairing session (checks if apps already exist)
   * SAFETY CHECK: Verifies kid_id exists in device_links before inserting into kid_apps
   */
  static async syncPackagesToSupabase(kidId: string, forceRefresh: boolean = false): Promise<void> {
    try {
      // SCAN GUARD: Check if scan is already in progress for this kid_id (unless force refresh)
      if (!forceRefresh && this.scanInProgress.has(kidId)) {
        console.log("SCAN_GUARD: Scan already in progress for Kid ID:", kidId, "- Skipping duplicate scan");
        return;
      }

      // SAFETY CHECK: Verify kid_id exists in device_links BEFORE attempting to insert into kid_apps
      // This prevents foreign key violation (ERROR 23503)
      console.log("SAFETY_CHECK: Verifying kid_id exists in device_links:", kidId);
      const { data: deviceLink, error: linkError } = await supabase
        .from('device_links')
        .select('kid_id, parent_id, status')
        .eq('kid_id', kidId)
        .limit(1);

      if (linkError) {
        console.error("SAFETY_CHECK_ERROR: Failed to verify kid_id in device_links:", linkError);
        // Don't throw - just log and return to prevent crash
        return;
      }

      if (!deviceLink || deviceLink.length === 0) {
        console.error("SAFETY_CHECK_FAILED: kid_id not found in device_links. Cannot insert into kid_apps.");
        console.log("SAFETY_CHECK: Waiting 2 seconds and retrying verification...");
        
        // Wait 2 seconds and retry once (in case of race condition)
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        const { data: retryLink, error: retryError } = await supabase
          .from('device_links')
          .select('kid_id, parent_id, status')
          .eq('kid_id', kidId)
          .limit(1);

        if (retryError || !retryLink || retryLink.length === 0) {
          console.error("SAFETY_CHECK_RETRY_FAILED: kid_id still not found in device_links after retry.");
          console.error("SAFETY_CHECK: Cannot proceed with syncPackagesToSupabase. Registration must complete first.");
          return;
        }
        
        console.log("SAFETY_CHECK_RETRY_SUCCESS: kid_id found in device_links after retry.");
      } else {
        console.log("SAFETY_CHECK_SUCCESS: kid_id verified in device_links. Proceeding with app sync.");
      }

      // SCAN GUARD: Check if apps already exist for this kid_id (prevent duplicate scans per pairing session)
      // Skip this check if forceRefresh is true
      if (!forceRefresh) {
        const { data: existingApps } = await supabase
          .from('kid_apps')
          .select('id')
          .eq('kid_id', kidId)
          .limit(1);
        
        if (existingApps && existingApps.length > 0) {
          console.log("SCAN_GUARD: Apps already exist for Kid ID:", kidId, "- Skipping scan (already synced)");
          return;
        }
      }

      // Mark scan as in progress
      this.scanInProgress.add(kidId);
      
      console.log("SCAN_START: Syncing for Kid ID:", kidId);
      
      const packages = await this.scanInstalledPackages();
      
      // DEBUG: Log raw packages immediately after retrieval
      console.log("RAW_PACKAGES_SAMPLE:", packages?.slice(0, 10));
      console.log("RAW_PACKAGE_COUNT:", packages?.length);
      
      console.log("SCAN_RESULT: Found " + packages.length + " apps.");

      // Prepare apps for UPSERT (deduplicate by kid_id, package_name)
      const appsToUpsert: Omit<KidApp, 'id' | 'created_at' | 'updated_at'>[] = [];

      // DEBUG: Log before filtering/processing
      console.log("FILTER_INPUT_COUNT:", packages?.length);

      for (const pkg of packages) {
        const isBrowser = this.isBrowserPackage(pkg.packageName);
        const appLabel = pkg.appName || pkg.packageName; // app_label (fallback to package_name)
        
        appsToUpsert.push({
          kid_id: kidId,
          package_name: pkg.packageName, // Required
          app_label: appLabel, // app_label (consolidated from app_name)
          is_blocked: false,
          is_browser: isBrowser,
        });
      }

      // DEBUG: Log after filtering/processing
      console.log("FILTER_OUTPUT_COUNT:", appsToUpsert.length);

      // GHOST INVENTORY: Populate exclusively from actual device scan (no hardcoded dummy apps)
      // If SCAN_RESULT is 0, inventory will remain empty until apps are installed
      if (appsToUpsert.length === 0) {
        console.log("SCAN_RESULT: 0 apps found. Inventory will remain empty until apps are installed.");
      }

      // UPSERT with deduplication by (kid_id, package_name) - matches UNIQUE constraint
      // This ensures no duplicate rows per kid_id
      // CRITICAL: Only proceed if kid_id was verified in device_links (safety check above)
      if (appsToUpsert.length > 0) {
        try {
          // FINAL VERIFICATION: Double-check kid_id exists before upsert
          const { data: finalCheck } = await supabase
            .from('device_links')
            .select('kid_id')
            .eq('kid_id', kidId)
            .limit(1);

          if (!finalCheck || finalCheck.length === 0) {
            console.error("FINAL_CHECK_FAILED: kid_id not in device_links. Aborting upsert to prevent 23503 error.");
            return;
          }

          const { error, data } = await supabase
            .from('kid_apps')
            .upsert(appsToUpsert, {
              onConflict: 'kid_id,package_name', // ONLY columns used for conflict target
              ignoreDuplicates: false,
            });

          if (error) {
            console.error("SUPABASE_SYNC_ERROR:", error);
            console.error('Failed to upsert apps:', error);
            // Check for foreign key violation
            if (error.code === '23503' || error.message?.includes('foreign key')) {
              console.error("FOREIGN_KEY_VIOLATION: kid_id may not exist in device_links. Registration may have failed.");
            }
            return;
          }

          // Verify successful response (no error means success)
          if (!error) {
            console.log("SCAN_COMPLETE: Successfully synced " + appsToUpsert.length + " apps to Supabase.");
            // DIRECTIVE v2.1: Instrumentation log after upsert completes
            const first3 = appsToUpsert.slice(0, 3).map(a => a.package_name);
            console.log("[JOIN] kid_apps upsert complete; kid_id:", kidId, "count:", appsToUpsert.length, "first3:", first3);
          }
        } catch (err: any) {
          console.error("SUPABASE_SYNC_ERROR:", err);
          // Don't throw - just log to prevent crash
          if (err.code === '23503' || err.message?.includes('foreign key')) {
            console.error("FOREIGN_KEY_VIOLATION: kid_id not found in device_links. Registration must complete first.");
          }
        }
      } else {
        console.log("SCAN_COMPLETE: No apps to sync.");
      }

      // Sync to accessibility service
      const { AccessibilityService } = await import('./accessibilityService');
      await AccessibilityService.syncGuardedPackages(kidId);
    } catch (error) {
      console.error("SUPABASE_SYNC_ERROR:", error);
      console.error('Failed to sync packages:', error);
    } finally {
      // Remove from scan guard
      this.scanInProgress.delete(kidId);
    }
  }

  static async getGuardedPackages(kidId: string): Promise<string[]> {
    try {
      // Database column: is_blocked
      const { data, error } = await supabase
        .from('kid_apps')
        .select('package_name')
        .eq('kid_id', kidId)
        .eq('is_blocked', true);

      if (error) return [];
      return data?.map(app => app.package_name) || [];
    } catch {
      return [];
    }
  }

  static async checkAccessibilityService(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
      const nativeModule = getPackageScannerModule();
      if (!nativeModule) return false;
      return await nativeModule.isAccessibilityServiceEnabled();
    } catch {
      return false;
    }
  }

  static async requestAccessibilityPermission(): Promise<void> {
    if (Platform.OS !== 'android') return;
    try {
      const nativeModule = getPackageScannerModule();
      if (!nativeModule) return;
      await nativeModule.requestAccessibilityPermission();
    } catch (error) {
      console.error('Failed to request accessibility permission:', error);
    }
  }

  /**
   * Manual refresh trigger - called by Parent or on demand
   * Forces a full rescan and sync of all installed packages
   */
  static async manualRefresh(kidId: string): Promise<void> {
    try {
      // Force refresh - rescan all packages and update app labels
      await this.syncPackagesToSupabase(kidId, true);
      
      // Invalidate accessibility cache to force reload
      const { AccessibilityService } = await import('./accessibilityService');
      await AccessibilityService.invalidateCache(kidId);
      await AccessibilityService.syncGuardedPackages(kidId);
    } catch (error) {
      console.error('Manual refresh failed:', error);
    }
  }

  /**
   * Block State Probe - reads directly from native AccessibilityService instance
   * Returns live debug information about the enforcement state
   */
  static async getBlockStateProbe(): Promise<BlockStateProbeResult> {
    if (Platform.OS !== 'android') {
      return {
        serviceConnected: false,
        blockedSetSize: 0,
        blockedSetSample: [],
        lastEventPackageName: null,
        instagramBlocked: false,
      };
    }

    try {
      // Call NativeModules.BlockStateProbe.getBlockStateProbe()
      const BlockStateProbeModule = NativeModules.BlockStateProbe as {
        getBlockStateProbe: () => Promise<{
          serviceAlive: boolean;
          blockedSetSize: number;
          blockedSetSample: string[];
          lastEventPackage: string | null;
          lastEventType: number;
          isInstagramBlocked: boolean;
        }>;
      } | undefined;

      if (!BlockStateProbeModule) {
        return {
          serviceConnected: false,
          blockedSetSize: 0,
          blockedSetSample: [],
          lastEventPackageName: null,
          instagramBlocked: false,
        };
      }

      const nativeResult = await BlockStateProbeModule.getBlockStateProbe();
      
      // Map native response to TypeScript interface
      return {
        serviceConnected: nativeResult.serviceAlive,
        blockedSetSize: nativeResult.blockedSetSize,
        blockedSetSample: nativeResult.blockedSetSample || [],
        lastEventPackageName: nativeResult.lastEventPackage || null,
        instagramBlocked: nativeResult.isInstagramBlocked,
      };
    } catch (error) {
      console.error('Block state probe failed:', error);
      return {
        serviceConnected: false,
        blockedSetSize: 0,
        blockedSetSample: [],
        lastEventPackageName: null,
        instagramBlocked: false,
      };
    }
  }
}

