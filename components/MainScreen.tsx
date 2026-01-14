import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Platform, TouchableOpacity, SafeAreaView, BackHandler, AppState as RNAppState, AppStateStatus } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PackageScannerService } from '../services/packageScanner';
import { AccessibilityService } from '../services/accessibilityService';
import { supabase } from '../services/supabase';
import { PinService } from '../services/pinService';
import { PinPad } from './PinPad';
import { AdminModeOverlay, AdminModeOverlayRef } from './AdminModeOverlay';
import { MirrorMateLogo } from './MirrorMateLogo';

interface MainScreenProps {
  kidId: string;
  onUnlock: () => void;
  onShowPinPad: () => void;
}

export const MainScreen: React.FC<MainScreenProps> = ({ kidId, onUnlock, onShowPinPad }) => {
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);
  const adminModeRef = useRef<AdminModeOverlayRef>(null);
  const insets = useSafeAreaInsets();
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [hasApps, setHasApps] = useState<boolean>(false);
  const [showPinModal, setShowPinModal] = useState<boolean>(false);
  const [showPinOverlay, setShowPinOverlay] = useState<boolean>(false);
  const [showAdminMode, setShowAdminMode] = useState<boolean>(false);
  const [pinPadShake, setPinPadShake] = useState<boolean>(false);

  useEffect(() => {
    checkAppsAndInitialize();
    loadStatus();
    checkAccessibilityService();
    
    // Exit admin mode when app backgrounds
    // K.I.S.S.: Hydrate native Set on app resume (foreground)
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'background' || nextAppState === 'inactive') {
        setShowAdminMode(false);
        setShowPinModal(false);
        setShowPinOverlay(false);
      } else if (nextAppState === 'active') {
        // App resumed - hydrate native Set with current blocked packages
        loadStatus();
      }
    };

    const appStateSubscription = RNAppState.addEventListener('change', handleAppStateChange);
    
    // GOLDILOCKS DIRECTIVE: Build blockedPackages cache from kid_apps.is_blocked
    // No permissions_queue subscription - kid_apps is the single source of truth
    const buildBlockedCache = async () => {
      try {
        const { data, error } = await supabase
          .from('kid_apps')
          .select('package_name, is_blocked')
          .eq('kid_id', kidId)
          .eq('is_blocked', true);

        if (error) {
          console.error('JOIN_BLOCKCACHE_INIT error:', error);
          return;
        }

        const blockedCount = data?.length || 0;
        const blockedPackages = new Set(data?.map(app => app.package_name) || []);
        
        // Store in AccessibilityService cache (logging happens inside updateBlockedCache)
        await AccessibilityService.updateBlockedCache(kidId, blockedPackages);
      } catch (error) {
        console.error('JOIN_BLOCKCACHE_INIT error:', error);
      }
    };

    // Initial cache build
    buildBlockedCache();

    // PERIODIC REFRESH: Start periodic re-fetch of kid_apps to refresh blocked packages
    // This ensures newly toggled blocks take effect without app restart
    AccessibilityService.startPeriodicRefresh(kidId);

    // Listen for kid_apps changes (single source of truth)
    // ENFORCEMENT LISTENER: Silent enforcement of is_blocked changes
    const appsChannel = supabase
      .channel(`mirror-mate-apps-${kidId}`)
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to INSERT, UPDATE, DELETE
          schema: 'public',
          table: 'kid_apps',
          filter: `kid_id=eq.${kidId}`,
        },
        async (payload) => {
          // If apps were inserted, update hasApps state
          if (payload.eventType === 'INSERT') {
            setHasApps(true);
            setIsInitializing(false);
            console.log('[MAINSCREEN] Apps detected, hiding initializing message');
          }
          
          // Silent enforcement: Update cache on is_blocked changes
          if (payload.eventType === 'UPDATE') {
            const updated = payload.new as any;
            const old = payload.old as any;
            
            // Check if is_blocked changed
            if (updated.is_blocked !== old.is_blocked) {
              const appLabel = updated.app_label || updated.package_name;
              const packageName = updated.package_name;
              const status = updated.is_blocked ? 'LOCKED' : 'OPEN';
              console.log(`JOIN_BLOCKCACHE_UPDATE pkg=${packageName} is_blocked=${updated.is_blocked}`);
              console.log(`ENFORCEMENT: [${appLabel}] is now [${status}]`);
              
              // Update cache immediately
              await AccessibilityService.updateBlockedPackage(kidId, packageName, updated.is_blocked);
            }
          }
          
          // Reload status for accessibility service enforcement
          await loadStatus();
        }
      )
      .subscribe();

    // Listen for manual refresh triggers from parent
    // Parent can trigger refresh by updating device_links or via a custom channel
    const refreshChannel = supabase
      .channel(`mirror-mate-refresh-${kidId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'device_links',
          filter: `kid_id=eq.${kidId}`,
        },
        async (payload) => {
          // Check if this is a refresh trigger (could check a flag in payload)
          // For now, trigger refresh on any device_links update
          await PackageScannerService.manualRefresh(kidId);
        }
      )
      .subscribe();

    return () => {
      appStateSubscription.remove();
      supabase.removeChannel(appsChannel);
      supabase.removeChannel(refreshChannel);
      // PERIODIC REFRESH: Stop periodic refresh when component unmounts
      AccessibilityService.stopPeriodicRefresh(kidId);
      if (longPressTimer.current) {
        clearTimeout(longPressTimer.current);
      }
    };
  }, [kidId]);

  const checkAppsAndInitialize = async () => {
    try {
      // Check if kid_apps has any entries for this kid_id
      const { data, error } = await supabase
        .from('kid_apps')
        .select('id')
        .eq('kid_id', kidId)
        .limit(1);

      if (error) {
        console.error('[MAINSCREEN] Error checking apps:', error);
        setIsInitializing(false);
        return;
      }

      if (!data || data.length === 0) {
        // No apps found - show initializing message
        console.log('[MAINSCREEN] No apps found, showing initializing message');
        setHasApps(false);
        setIsInitializing(true);
        
        // Trigger Ghost scan to populate apps from device
        try {
          await PackageScannerService.syncPackagesToSupabase(kidId);
          // Re-check after scan
          const { data: recheckData } = await supabase
            .from('kid_apps')
            .select('id')
            .eq('kid_id', kidId)
            .limit(1);
          
          if (recheckData && recheckData.length > 0) {
            setHasApps(true);
            setIsInitializing(false);
          } else {
            // Still no apps - keep showing initializing message
            setIsInitializing(true);
          }
        } catch (scanError) {
          console.error('[MAINSCREEN] Ghost scan failed:', scanError);
          setIsInitializing(true);
        }
      } else {
        setHasApps(true);
        setIsInitializing(false);
      }
    } catch (error) {
      console.error('[MAINSCREEN] Error in checkAppsAndInitialize:', error);
      setIsInitializing(false);
    }
  };

  const loadStatus = async () => {
    // GOLDILOCKS DIRECTIVE: Sync to accessibility service using kid_apps.is_blocked
    // This performs Interrupt & Exit enforcement
    await AccessibilityService.syncGuardedPackages(kidId);
  };

  const checkAccessibilityService = async () => {
    await PackageScannerService.checkAccessibilityService();
  };

  const handleLogoPressIn = () => {
    // Start 5-second timer for emergency admin mode entry
    // If already in admin mode, this will trigger exit
    // If PIN overlay is visible, do nothing (avoid double triggers)
    if (showPinOverlay) {
      return;
    }
    if (showAdminMode) {
      // Exit admin mode on long-press
      longPressTimer.current = setTimeout(() => {
        console.log('[MAINSCREEN] Logo long-press in admin mode - exiting and applying changes');
        handleAdminModeExit();
      }, 5000);
    } else {
      // Enter admin mode on long-press
      longPressTimer.current = setTimeout(() => {
        console.log('[MAINSCREEN] Logo long-press completed - showing PIN overlay');
        console.log("LONG_PRESS_FIRED: opening PIN overlay");
        setShowPinOverlay(true);
      }, 5000);
    }
  };

  const handleLogoPressOut = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handlePinComplete = async (pin: string) => {
    // Verify PIN locally (offline) using universal PIN verification
    // PIN must be exactly 4 digits (validated in verifyPin)
    const isValid = await PinService.verifyPin(pin);
    
    if (isValid) {
      console.log('[MAINSCREEN] PIN verified - entering admin mode');
      
      // Close PIN modal immediately
      setShowPinModal(false);
      setShowAdminMode(true);
      setPinPadShake(false); // Reset shake state
    } else {
      console.log('[MAINSCREEN] PIN incorrect - shaking and showing error');
      // Trigger shake animation
      setPinPadShake(true);
      // Reset shake state after animation completes
      setTimeout(() => setPinPadShake(false), 300);
      // Keep showing PIN modal for retry (PinPad will show "Wrong PIN" and clear)
    }
  };

  const handlePinCancel = () => {
    setShowPinModal(false);
  };

  const handleAdminModeExit = async () => {
    console.log('[MAINSCREEN] Admin mode exit - applying changes and locking');
    
    // EXIT = LOCK + APPLY (atomic operation)
    // 1) APPLY: Persist current toggle states in ONE batch write to Supabase
    // 2) ENGAGE: Trigger Join-side lock enforcement
    // 3) HIDE: Close Admin Mode overlay
    // 4) RETURN: Return to logo-only Join home screen
    
    try {
      // Apply changes via AdminModeOverlay ref
      if (adminModeRef.current) {
        await adminModeRef.current.applyChanges();
      }
      
      // Hide admin mode overlay
      setShowAdminMode(false);
      
      // Reload status to enforce locks
      await loadStatus();
      
      console.log('[MAINSCREEN] Admin mode exited - changes applied and locks engaged');
    } catch (error) {
      console.error('[MAINSCREEN] Error during admin mode exit:', error);
      // Still hide admin mode even if batch write fails
      setShowAdminMode(false);
    }
  };

  const handleLock = () => {
    // Legacy handler - now uses handleAdminModeExit
    handleAdminModeExit();
  };

  // MATE VIEW: Show "MIRROR MATE: LINKED" (no APP LOCK button - moved to AdminModeOverlay)
  // SafeAreaView with #000000 background
  // Logo is long-pressable for 6 seconds to trigger admin mode
  // APP LOCK is now exclusively in AdminModeOverlay (accessible via long-press + PIN)
  return (
    <SafeAreaView style={styles.safeArea}>
      {/* MIRROR MATE: LINKED Label - Centered */}
      <View style={styles.contentContainer}>
        {/* Logo with long-press handler (6 seconds) */}
        <Pressable
          onPressIn={handleLogoPressIn}
          onPressOut={handleLogoPressOut}
        >
          <MirrorMateLogo />
        </Pressable>
        
        <Text style={styles.linkedLabel}>MIRROR ACTIVE</Text>
        
        {/* Show initializing message if apps are still loading */}
        {isInitializing && !hasApps && (
          <Text style={styles.initializingText}>INITIALIZING MIRROR MATE... STANDBY.</Text>
        )}
      </View>

      {/* Admin Mode Overlay */}
      <AdminModeOverlay
        ref={adminModeRef}
        kidId={kidId}
        visible={showAdminMode}
        onLock={handleLock}
      />

      {/* PIN Entry Overlay */}
      {showPinOverlay && (
        <View style={{
          position: "absolute",
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: "rgba(0,0,0,0.92)",
          justifyContent: "center",
          paddingHorizontal: 20,
          zIndex: 9999,
        }}>
          <PinPad
            title="ENTER SECURITY PIN"
            shouldShake={pinPadShake}
            onComplete={async (pin) => {
              const ok = await PinService.verifyPin(pin);
              if (ok) {
                setShowPinOverlay(false);
                setShowAdminMode(true); // existing behavior
                setPinPadShake(false);
              } else {
                setPinPadShake(true);
                setTimeout(() => setPinPadShake(false), 300);
              }
            }}
            onCancel={() => {
              setShowPinOverlay(false);
              setPinPadShake(false);
            }}
          />
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#000000',
  },
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  contentContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  linkedLabel: {
    color: '#FF00FF',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
    marginTop: 20,
    marginBottom: 20,
  },
  initializingText: {
    color: '#FF00FF',
    fontSize: 16,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
    paddingHorizontal: 20,
    marginTop: 20,
  },
  modalContainer: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '100%',
    maxWidth: 400,
  },
});

