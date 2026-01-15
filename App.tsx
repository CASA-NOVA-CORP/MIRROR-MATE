
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, StyleSheet, AppState as RNAppState, AppStateStatus, NativeModules } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HostGenerator } from './components/HostGenerator';
import { JoinReceiver } from './components/JoinReceiver';
import { MainScreen } from './components/MainScreen';
import { PinPad } from './components/PinPad';
import { AlignmentGate } from './components/AlignmentGate';
import { CreatePinScreen } from './components/CreatePinScreen';
import { PinService } from './services/pinService';
import { PackageScannerService } from './services/packageScanner';
import { PairingService } from './services/pairingService';
import { AccessibilityService } from './services/accessibilityService';
import { supabase } from './services/supabase';


type AppState = 'alignment_gate' | 'create_pin' | 'host' | 'join' | 'silent' | 'emergency' | 'host_pin_gate';

// PIN GATE STABILITY: Background threshold (5 seconds)
const PIN_BACKGROUND_THRESHOLD_MS = 5000;

export default function App() {
  const [appState, setAppState] = useState<AppState>('alignment_gate');
  const [kidId, setKidId] = useState<string | null>(null);
  const [showPinPad, setShowPinPad] = useState<boolean>(false);
  const [showHostPinGate, setShowHostPinGate] = useState<boolean>(false);
  const [hostPinPadShake, setHostPinPadShake] = useState<boolean>(false);
  
  // PIN GATE STABILITY: Session state
  const [pinUnlocked, setPinUnlocked] = useState<boolean>(false);
  const lastBackgroundAtRef = useRef<number | null>(null);
  const isManuallyLockedRef = useRef<boolean>(false);
  
  // BOOTSTRAP GUARD: Prevent destructive cleanup during initial mount
  const hasBootstrapped = useRef<boolean>(false);

  // JOIN IDENTITY STATE: Single source of truth for JOIN identity (event-driven, no polling)
  const [joinIdentity, setJoinIdentity] = useState<{
    role: 'HOST' | 'JOIN' | null;
    kidId: string | null;
    deviceLinkId: string | null;
  }>({
    role: null,
    kidId: null,
    deviceLinkId: null,
  });

  useEffect(() => {
    initializeApp();
    
    // Check PIN on app state changes (cold start, background to foreground)
    const subscription = RNAppState.addEventListener('change', handleAppStateChange);
    
    // K.I.S.S. BLOCKLIST DETOX: No hardcoded blocking - only HOST toggles control enforcement
    // Cloud→Spine listeners will hydrate blocklist when available
    if (NativeModules.GameGuardModule) {
      NativeModules.GameGuardModule.updateBlockedAppsArray([]);
    }
    
    return () => {
      subscription.remove();
    };
  }, []);

  // JOIN IDENTITY HYDRATION: Load identity from disk once on mount (event-driven, no polling)
  useEffect(() => {
    const hydrateJoinIdentity = async () => {
      try {
        const role = await PinService.getRole();
        const kidId = await PinService.getJoinId();
        const deviceLinkId = await PinService.getDeviceLinkId();
        
        // Only update if identity is valid
        if (role && kidId && deviceLinkId) {
          setJoinIdentity({ role, kidId, deviceLinkId });
          console.log('[JOIN_IDENTITY_HYDRATION] Identity loaded:', {
            role,
            hasKidId: !!kidId,
            hasDeviceLinkId: !!deviceLinkId
          });
        } else {
          console.log('[JOIN_IDENTITY_HYDRATION] No valid identity found');
        }
      } catch (error) {
        console.error('[JOIN_IDENTITY_HYDRATION] Error loading identity:', error);
      }
    };

    // Load identity once on mount (no polling, no delays)
    hydrateJoinIdentity();
  }, []);

  // JOIN BACKGROUND SYNC: Realtime listener for JOIN devices (identity-gated, event-driven)
  // This ensures Host toggles immediately update native enforcement, even when app is in background
  // DEPENDENCY: Re-runs when joinIdentity changes (after pairing/hydration)
  useEffect(() => {
    // Identity gate: Only proceed if JOIN identity is valid
    if (joinIdentity.role !== 'JOIN' || !joinIdentity.kidId || !joinIdentity.deviceLinkId) {
      console.log('[JOIN_BACKGROUND_SYNC] Skipping listener setup - identity not ready:', {
        role: joinIdentity.role,
        hasKidId: !!joinIdentity.kidId,
        hasDeviceLinkId: !!joinIdentity.deviceLinkId
      });
      return;
    }

    let joinRealtimeChannel: ReturnType<typeof supabase.channel> | null = null;
    let isSubscribed = false;

    const kidId = joinIdentity.kidId;

    console.log('[JOIN_BACKGROUND_SYNC] Setting up Realtime listener for kid_id:', kidId);

    // TEMPORARY: Remove filter to test if it's a filter syntax issue vs Realtime/RLS issue
    // Once confirmed working, restore filter: filter: `kid_id=eq.${kidId}`
    // Subscribe to kid_apps changes for this kid_id
    joinRealtimeChannel = supabase
      .channel(`join-kid-apps`)
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to INSERT, UPDATE
          schema: 'public',
          table: 'kid_apps',
          // TEMPORARY: Filter removed to test if it's a filter syntax issue vs Realtime/RLS issue
          // TODO: Restore filter once confirmed working: filter: `kid_id=eq.${kidId}`,
        },
        async (payload) => {
          // Filter in handler: only process events for this kid_id
          const payloadKidId = (payload.new as any)?.kid_id || (payload.old as any)?.kid_id;
          if (payloadKidId !== kidId) {
            console.log('[JOIN_BACKGROUND_SYNC] Ignoring event for different kid_id:', payloadKidId);
            return;
          }

          console.log('[JOIN_BACKGROUND_SYNC] Realtime event received:', payload.eventType, 'for kid_id:', kidId);
          
          // Trigger existing proven sync path
          console.log('[JOIN_SYNC_START] kid_id=', kidId);
          
          try {
            // Use existing proven path: AccessibilityService.syncGuardedPackages
            // This fetches blocked apps and updates native enforcement
            // forceWrite=true: Realtime events mean Host explicitly toggled, so we trust empty lists
            await AccessibilityService.syncGuardedPackages(kidId, true);
            console.log('[JOIN_SYNC_COMPLETE] kid_id=', kidId);
          } catch (error) {
            console.error('[JOIN_BACKGROUND_SYNC] Error in sync path:', error);
          }
        }
      )
      .subscribe((status, err) => {
        console.log('[JOIN_BACKGROUND_SYNC] Subscribe status:', status);
        if (err) {
          console.error('[JOIN_BACKGROUND_SYNC] Subscribe error:', err);
        }
        if (status === 'SUBSCRIBED') {
          isSubscribed = true;
          console.log('[JOIN_BACKGROUND_SYNC] Listener subscribed successfully for kid_id:', kidId);
          console.log('[JOIN_BACKGROUND_SYNC] listener active');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('[JOIN_BACKGROUND_SYNC] Channel error for kid_id:', kidId);
        }
      });

    return () => {
      if (joinRealtimeChannel && isSubscribed) {
        console.log('[JOIN_BACKGROUND_SYNC] Cleaning up Realtime listener');
        supabase.removeChannel(joinRealtimeChannel);
      }
    };
  }, [joinIdentity]); // Re-run when identity changes (after pairing/hydration)

  // HOST RESUME CHECK: Check for existing paired session and resume to Command Center
  const checkHostResume = useCallback(async (): Promise<boolean> => {
    try {
      const isHost = await PinService.getIsHost();
      if (isHost !== true) {
        return false; // Not a host, no resume needed
      }

      // Get host's parent_id (stored or fallback to auth.uid() or TEMP_HOST_ID)
      let hostParentId = await PinService.getHostId();
      
      // If not stored, try to get from auth or use TEMP_HOST_ID fallback
      if (!hostParentId) {
        const { supabase } = await import('./services/supabase');
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user?.id) {
            hostParentId = user.id;
            console.log('[HOST] resume check: Using auth.uid() as parent_id:', hostParentId);
          } else {
            hostParentId = 'TEMP_HOST_ID';
            console.log('[HOST] resume check: Using TEMP_HOST_ID fallback');
          }
        } catch {
          hostParentId = 'TEMP_HOST_ID';
          console.log('[HOST] resume check: Auth check failed, using TEMP_HOST_ID fallback');
        }
      } else {
        console.log('[HOST] resume check: Using stored parent_id:', hostParentId);
      }
      
      // Query device_links for most recent paired row
      const { supabase } = await import('./services/supabase');
      const { data: pairedLink, error } = await supabase
        .from('device_links')
        .select('id, kid_id, pairing_code, parent_id, status, expires_at')
        .eq('parent_id', hostParentId)
        .eq('status', 'paired')
        .not('kid_id', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      
      if (error) {
        console.log('[HOST] resume check: Query error (non-critical):', error.message);
        return false;
      } else if (pairedLink && pairedLink.kid_id) {
        // Check if expired (optional)
        if (pairedLink.expires_at) {
          const expiresAt = new Date(pairedLink.expires_at);
          if (expiresAt.getTime() < Date.now()) {
            console.log('[HOST] resume check: Found paired link but expired');
            return false;
          }
        }
        
        // Found valid paired session - resume to Command Center
        console.log('[HOST] resume check: found paired link - kid_id:', pairedLink.kid_id, 'pairing_code:', pairedLink.pairing_code);
        
        // Store pairing state for downstream components
        await PinService.setPairingId(pairedLink.id);
        await PinService.setJoinId(pairedLink.kid_id);
        await PinService.storeDeviceLinkId(pairedLink.id);
        if (pairedLink.pairing_code) {
          await PinService.storePairingCode(pairedLink.pairing_code);
        }
        await PinService.storeHostId(hostParentId);
        
        // Check PIN gate requirements
        const isHostPinSet = await PinService.isPinSet();
        if (isHostPinSet && !pinUnlocked) {
          console.log('[HOST] resume check: PIN set but not unlocked - showing PIN gate');
          setShowHostPinGate(true);
          setAppState('host_pin_gate');
          return true; // Resume check triggered navigation
        }
        
        // Navigate directly to host (which will show Command Center via HostGenerator)
        console.log('[HOST] resume check: Navigating to Command Center');
        setAppState('host');
        return true; // Resume check triggered navigation
      } else {
        console.log('[HOST] resume check: none');
        return false;
      }
    } catch (error) {
      console.error('[HOST] resume check: Exception (non-critical):', error);
      return false;
    }
  }, [pinUnlocked]);

  const initializeApp = async () => {
    // PAIRING ZOMBIE CLEANUP: Clean up orphaned pairing attempts on app start
    // This prevents test pollution and duplicate key conflicts
    try {
      const { PairingService } = await import('./services/pairingService');
      await PairingService.cleanupZombiePairings(10); // 10 minute TTL
    } catch (error) {
      console.log('[APP] Zombie cleanup failed (non-critical):', error);
    }
    
    // ROLE PERSISTENCE: Check if role is stored
    const isHost = await PinService.getIsHost();
    const isAuthed = await (async () => {
      try {
        const { supabase } = await import('./services/supabase');
        const { data: { user } } = await supabase.auth.getUser();
        return !!user;
      } catch {
        return false;
      }
    })();
    const pinSet = await PinService.isPinSet();
    
    // ROUTING DECISION LOG: Log state on every render decision
    const roleText = isHost === null ? null : (isHost ? 'HOST' : 'JOIN');
    console.log('[ROUTING] State machine:', {
      role: roleText,
      isAuthed,
      pinSet,
      pinUnlocked,
      appState
    });
    
    // UI_DEBUG: Log current role
    const roleTextForLog = isHost === null ? 'NULL' : (isHost ? 'HOST' : 'JOIN');
    console.log(`UI_DEBUG: Current Role is [${roleTextForLog}]`);
    
    // HOST RESUME CHECK: If host, check for existing paired session and resume to Command Center
    if (isHost === true) {
      const resumed = await checkHostResume();
      if (resumed) {
        hasBootstrapped.current = true; // Bootstrap complete - resume triggered navigation
        return; // Resume check triggered navigation, exit early
      }
    }
    
    // END HOST AMNESIA: If host, PIN set, deviceLinkId exists, and PIN unlocked -> route directly to host
    if (isHost === true) {
      const isHostPinSet = await PinService.isPinSet();
      const deviceLinkId = await PinService.getDeviceLinkId();
      
      if (isHostPinSet && deviceLinkId && pinUnlocked) {
        console.log('[APP] END HOST AMNESIA: Host with deviceLinkId and unlocked PIN - routing directly to host');
        hasBootstrapped.current = true; // Bootstrap complete - routing to host
        setAppState('host');
        return;
      } else if (isHostPinSet && !pinUnlocked) {
        console.log('[APP] Host PIN is set - requiring PIN entry');
        setShowHostPinGate(true);
        setAppState('host_pin_gate');
        return; // PIN gate is part of bootstrap, not completion
      } else if (isHostPinSet && pinUnlocked) {
        console.log('[APP] Host PIN is set but already unlocked this session - skipping gate');
      }
    }
    
    // Check if device is successfully paired
    // Variable mapping: kidId -> joinerId (internal only, DB column stays kid_id)
    const storedJoinerId = await PinService.getJoinId(); // joiner_id logic (maps to kid_id in storage)
    const hasPin = await PinService.getPinHash();
    const deviceLinkId = await PinService.getDeviceLinkId();
    
    // STATE RECOVERY: Force re-fetch device_links status from Supabase
    // If paired status detected but no record found, REVERT to Alignment Gate
    let isPaired = false;
    let pairingStatus = 'none';
    
    // STRICT DEFINITION: isPaired = pairingStatus === 'paired' AND device_link_id is non-null
    if (storedJoinerId && hasPin && deviceLinkId) {
      try {
        const { supabase } = await import('./services/supabase');
        
        // STATE RECOVERY: Re-fetch device_links (no filter, get all records for this kid_id)
        const { data, error } = await supabase
          .from('device_links')
          .select('status, kid_id, device_name, parent_id')
          .eq('kid_id', storedJoinerId)
          .order('created_at', { ascending: false })
          .limit(1);
        
        if (error) {
          console.error('[APP] Error re-fetching device_links:', error);
          pairingStatus = 'error';
        } else if (!data || data.length === 0) {
          // STATE RECOVERY: No record found - REVERT to Alignment Gate
          console.log('[APP] STATE RECOVERY: No device_links record found. Reverting to Alignment Gate.');
          // BOOTSTRAP GUARD: Only clear if bootstrap completed or explicit reset
          if (hasBootstrapped.current) {
            await PinService.clearPairingStateLocalOnly();
            await PinService.clearPin();
          }
          hasBootstrapped.current = true; // Bootstrap complete - routing to alignment gate
          setAppState('alignment_gate');
          return;
        } else {
          const record = data[0];
          pairingStatus = record.status || 'unknown';
          // STRICT: Only consider paired if status === 'paired' AND device_link_id exists
          isPaired = record.status === 'paired' && !!deviceLinkId;
          
          if (isPaired) {
            console.log('[APP] Persistent pairing verified: status = paired for kid_id:', storedJoinerId);
          } else {
            console.log('[APP] Pairing not persistent: status =', pairingStatus, 'device_link_id =', deviceLinkId);
          }
        }
      } catch (error) {
        console.error('[APP] Error checking pairing status:', error);
        pairingStatus = 'error';
        isPaired = false;
      }
    }
    
    // UI_DEBUG: Log current status
    console.log(`UI_DEBUG: Current Status is [${pairingStatus}], isPaired = [${isPaired}], device_link_id = [${deviceLinkId}]`);

    // AUTO-HEALING BOOTSTRAP: Check for stale pairing attempts and auto-reset
    // FIX THE LOOP: Skip auto-heal if user is in PIN creation flow (HOST without PIN) or create_pin state
    // Only run auto-heal BEFORE user selects Host/Join, OR when user explicitly taps "Reset"
    const shouldSkipAutoHeal = (isHost === true && !pinSet) || appState === 'create_pin';

    if (shouldSkipAutoHeal) {
      console.log('[AUTO-HEAL] Skipped (PIN flow active)');
      // Don't run auto-heal during PIN creation - let user complete the flow
      // Continue to routing logic below
    } else if (isHost !== null) {
      // JOINER: If role === 'JOIN' AND pairingStatus !== 'paired' AND hasAnyPairingKeys -> AUTO-RESET
      if (isHost === false && !isPaired) {
        const hasAnyPairingKeys = !!(deviceLinkId || await PinService.getPairingCode() || await PinService.getPairingId());
        if (hasAnyPairingKeys && !deviceLinkId) {
          console.log('[AUTO-HEAL] BOOTSTRAP: Joiner role detected but not paired - auto-resetting');
          await PairingService.resetLocalPairingState();
          hasBootstrapped.current = true; // Bootstrap complete - routing to alignment gate
          setAppState('alignment_gate');
          return;
        }
      }

      // HOST: If role === 'HOST' AND pairingStatus === 'pending' AND lastPairAttemptAt > 10 mins -> AUTO-RESET
      // DO NOT auto-reset if lastPairAttemptAt is missing (host may have just started)
      // DO NOT auto-reset if PIN is not set (user is creating PIN)
      if (isHost === true && !isPaired && pinSet) {
        const lastPairAttemptAt = await PinService.getLastPairAttemptAt();
        if (lastPairAttemptAt) {
          const tenMinutesAgo = Date.now() - (10 * 60 * 1000);
          if (lastPairAttemptAt < tenMinutesAgo) {
            console.log('[AUTO-HEAL] BOOTSTRAP: Host role detected with stale pairing attempt (>10 mins) - auto-resetting');
            await PairingService.resetLocalPairingState();
            hasBootstrapped.current = true; // Bootstrap complete - routing to alignment gate
            setAppState('alignment_gate');
            return;
          }
        }
        // If lastPairAttemptAt is missing, DO NOT auto-reset host (this is currently happening)
        // Host may have just started and not yet generated a code
      }
    }

    // ROLE PERSISTENCE RULE: If role is persisted, skip Alignment Gate
    if (isHost !== null) {
      if (isPaired && storedJoinerId && hasPin) {
        // Device is paired - go to silent mode (MateView)
        await PinService.syncPinFromSupabase();
        setKidId(storedJoinerId);
        
        // Trigger Ghost scan on cold start
        console.log("COLD_START: App already paired, triggering Ghost scan for Joiner ID:", storedJoinerId);
await PackageScannerService.syncPackagesToSupabase(storedJoinerId);

console.log("[CLOUD_SPINE_APPLY]", { kid_id: storedJoinerId });
await AccessibilityService.syncGuardedPackages(storedJoinerId);

        // CLOUD_SPINE_APPLY_FROM_APP: Force sync when joiner identity is confirmed
        if (isHost === false) {
          console.log("CLOUD_SPINE_APPLY_FROM_APP kidId=", storedJoinerId);
          await AccessibilityService.syncGuardedPackages(storedJoinerId);
        }

console.log("COLD_START: Ghost scan completed.");

        
        hasBootstrapped.current = true; // Bootstrap complete - routing to silent mode
        setAppState('silent');
        return;
      } else {
        // STATE RECOVERY: Role persisted but not paired - clear stale state and revert
        // LOOP KILLER: Do NOT clear role if we're in host flow (appState === 'host' or about to route to host)
        // Only clear role if user explicitly hits "Reset"
        const isInHostFlow = isHost === true && (appState === 'host' || appState === 'create_pin' || appState === 'host_pin_gate');
        
        // STORAGE_CHECK: For JOIN role, check AsyncStorage keys before clearing state
        if (isHost === false) {
          const storedJoinId = await AsyncStorage.getItem("@mirror_mate:join_id"); // this IS kid_id
          const storedDeviceLinkId = await AsyncStorage.getItem("@mirror_mate:device_link_id");
          const storedRole = isHost === false ? "JOIN" : "HOST";
          
          console.log("STORAGE_CHECK role=", storedRole, "joinId=", storedJoinId, "device_link_id=", storedDeviceLinkId);
          
          // If AsyncStorage indicates pairing, treat as paired and route to silent flow
          const joinIsValid = storedRole === "JOIN" && !!storedJoinId && !!storedDeviceLinkId;
          if (joinIsValid) {
            console.log('[APP] STORAGE_CHECK: JOIN pairing found in AsyncStorage - treating as paired');
            setKidId(storedJoinId);
            await PinService.syncPinFromSupabase();
            console.log("COLD_START: App already paired (from AsyncStorage), triggering Ghost scan for Joiner ID:", storedJoinId);
            await PackageScannerService.syncPackagesToSupabase(storedJoinId);
            console.log("[CLOUD_SPINE_APPLY]", { kid_id: storedJoinId });
            await AccessibilityService.syncGuardedPackages(storedJoinId);
            console.log("CLOUD_SPINE_APPLY_FROM_APP kidId=", storedJoinId);
            await AccessibilityService.syncGuardedPackages(storedJoinId);
            console.log("COLD_START: Ghost scan completed.");
            hasBootstrapped.current = true; // Bootstrap complete - routing to silent mode
            setAppState('silent');
            return;
          }
        }
        
        if (!isPaired && (storedJoinerId || hasPin) && !isInHostFlow) {
          console.log('[APP] STATE RECOVERY: Role persisted but pairing invalid. Clearing stale state.');
          // BOOTSTRAP GUARD: Only clear if bootstrap completed or explicit reset
          if (hasBootstrapped.current) {
            await PinService.clearPairingStateLocalOnly();
            if (!hasPin) {
              await PinService.clearPin();
            }
          } else {
            console.log('[APP] BOOTSTRAP GUARD: Skipping cleanup during initial mount');
          }
        } else if (isInHostFlow) {
          console.log('[APP] STATE RECOVERY: Skipped (host flow active - preserving role)');
        }
        
        // SINGLE SOURCE OF TRUTH: Route directly to role-specific screen
        // ROUTING GUARD: Host must NEVER route to join
        if (isHost === true) {
          // HOST ROUTING RULES:
          // If role === 'HOST' AND pinSet === false → render ONLY CreatePinScreen
          // If role === 'HOST' AND pinSet === true AND pinUnlocked === false → render ONLY EnterPinScreen (host_pin_gate)
          // If role === 'HOST' AND pinSet === true AND pinUnlocked === true → proceed to host flow
          const isHostPinSet = await PinService.isPinSet();
          if (!isHostPinSet) {
            console.log('[APP] Host role but PIN not set - showing CreatePinScreen');
            setAppState('create_pin');
          } else if (!pinUnlocked) {
            console.log('[APP] Host PIN is set but not unlocked - showing PIN gate');
            setShowHostPinGate(true);
            setAppState('host_pin_gate');
          } else {
            console.log('[APP] Host PIN is set and unlocked - proceeding to host flow');
            setAppState('host');
          }
        } else if (isHost === false) {
          // JOIN ROUTING: Only route to join if role is explicitly JOIN
          hasBootstrapped.current = true; // Bootstrap complete - routing to join
          setAppState('join');
        }
        hasBootstrapped.current = true; // Bootstrap complete - role routing complete
        return;
      }
    }

    // HOST/JOIN ALIGNMENT: No role persisted - ALWAYS show Alignment Gate first
    // Do not auto-assign Host, do not skip Alignment Gate
    if (!isPaired) {
      console.log("CLEAN_SLATE: Device not paired, resetting and forcing Alignment Gate");
      await PinService.storeIntent('');
      // BOOTSTRAP GUARD: Only clear if bootstrap completed or explicit reset
      if (hasBootstrapped.current && !hasPin) {
        await PinService.clearPin();
      } else if (!hasBootstrapped.current) {
        console.log('[APP] BOOTSTRAP GUARD: Skipping PIN clear during initial mount');
      }
    }
    
    // Fresh device with no role must show Alignment Gate
    setAppState('alignment_gate');
    
    // BOOTSTRAP COMPLETE: Mark bootstrap as complete after all checks and hydration
    hasBootstrapped.current = true;
    console.log('[APP] BOOTSTRAP: Initialization complete, cleanup guard enabled');
  };

  const handleAppStateChange = async (nextAppState: AppStateStatus) => {
    // PIN GATE STABILITY: Track background time
    if (nextAppState === 'background' || nextAppState === 'inactive') {
      lastBackgroundAtRef.current = Date.now();
      console.log('[APP] App went to background at:', lastBackgroundAtRef.current);
    }
    
    // PIN GATE STABILITY: Require PIN when app comes to foreground ONLY if:
    // 1. User manually locked (isManuallyLockedRef.current === true), OR
    // 2. App was backgrounded for >= PIN_BACKGROUND_THRESHOLD_MS, OR
    // 3. PIN was never unlocked this session (pinUnlocked === false)
    if (nextAppState === 'active') {
      const isHost = await PinService.getIsHost();
      if (isHost === true) {
        const isHostPinSet = await PinService.isPinSet();
        if (isHostPinSet && appState !== 'host_pin_gate' && appState !== 'create_pin') {
          // Check if we should require PIN
          const shouldRequirePin = 
            isManuallyLockedRef.current || // Manual lock
            !pinUnlocked || // Never unlocked this session
            (lastBackgroundAtRef.current !== null && 
             Date.now() - lastBackgroundAtRef.current >= PIN_BACKGROUND_THRESHOLD_MS); // Backgrounded too long
          
          if (shouldRequirePin) {
            console.log('[APP] App came to foreground - requiring host PIN', {
              manuallyLocked: isManuallyLockedRef.current,
              pinUnlocked,
              backgroundTime: lastBackgroundAtRef.current ? Date.now() - lastBackgroundAtRef.current : null
            });
            setPinUnlocked(false); // Reset unlock state
            setShowHostPinGate(true);
            setAppState('host_pin_gate');
          } else {
            console.log('[APP] App came to foreground - PIN already unlocked this session, skipping gate');
          }
        }
      }
    }
    // In silent mode, app stays silent even when coming to foreground
    // Emergency PIN is accessed via long-press on MainScreen
  };

  const handlePaired = async (newKidId: string) => {
    // Variable mapping: newKidId -> newJoinerId (internal only, DB column stays kid_id)
const newJoinerId = newKidId; // joiner_id logic (maps to kid_id in DB)
    setKidId(newJoinerId);
    // Initial scan (already triggered in JoinReceiver, but keep for safety)
    console.log("[JOIN] Joiner paired successfully. Joiner ID:", newJoinerId);
    await PackageScannerService.syncPackagesToSupabase(newJoinerId);
    
    console.log("[CLOUD_SPINE_APPLY]", { kid_id: newJoinerId });
    await (NativeModules.PackageScanner?.setGuardedPackages?.(["com.instagram.android"]) ?? Promise.resolve());

    // CLOUD_SPINE_APPLY_FROM_APP: Force sync when joiner identity is confirmed
    console.log("CLOUD_SPINE_APPLY_FROM_APP kidId=", newJoinerId);
    await AccessibilityService.syncGuardedPackages(newJoinerId);

    // JOIN_IDENTITY_SAVED: Persist join identity to native storage
    const deviceLinkId = await PinService.getDeviceLinkId();
    if (NativeModules.GameGuardModule) {
      NativeModules.GameGuardModule.setJoinIdentity(newJoinerId, deviceLinkId ?? "");
      console.log("JOIN_IDENTITY_SAVED kidId=", newJoinerId, "device_link_id=", deviceLinkId);
    }

    // JOIN_PERSIST_OK: Persist pairing state to AsyncStorage for bootstrap recovery
    await AsyncStorage.setItem("@mirror_mate:kid_id", newJoinerId);
    if (deviceLinkId) {
      await AsyncStorage.setItem("@mirror_mate:device_link_id", deviceLinkId);
    } else {
      await AsyncStorage.setItem("@mirror_mate:device_link_id", "");
    }
    await AsyncStorage.setItem("@mirror_mate:is_paired", "true");
    console.log("JOIN_PERSIST_OK kidId=", newJoinerId, "device_link_id=", deviceLinkId);
    
    // TRIGGER REALTIME LISTENER: Update identity state immediately after pairing (event-driven)
    // This ensures the Realtime listener is set up immediately after pairing completes
    setJoinIdentity({
      role: 'JOIN',
      kidId: newJoinerId,
      deviceLinkId: deviceLinkId ?? '',
    });
    console.log('[JOIN_PAIRED] Identity state updated - Realtime listener will be triggered');
    
    // Go to silent mode - no UI visible
    setAppState('silent');
  };

  const handleEmergencyUnlock = () => {
    setShowPinPad(false);
    setAppState('silent');
  };

  const handlePinComplete = async (pin: string) => {
    const isValid = await PinService.verifyPin(pin);
    if (isValid) {
      setShowPinPad(false);
      setAppState('silent');
    } else {
      // Wrong PIN - keep showing pad
      setShowPinPad(true);
    }
  };

  const handleRoleSelected = async (isHost: boolean) => {
    // Store role for persistence
    await PinService.setRole(isHost ? 'HOST' : 'JOIN');
    // Store a default intent (can be updated later if needed)
    await PinService.storeIntent('MY_CHILD'); // Default intent
    // ROUTING GUARD: Host must NEVER route to join
    if (isHost) {
      // HOST: Check if PIN needs to be created first
      const isHostPinSet = await PinService.isPinSet();
      if (!isHostPinSet) {
        console.log('[APP] Host selected but PIN not set - showing CreatePinScreen');
        setAppState('create_pin');
      } else if (!pinUnlocked) {
        console.log('[APP] Host selected, PIN set but not unlocked - showing PIN gate');
        setShowHostPinGate(true);
        setAppState('host_pin_gate');
      } else {
        console.log('[APP] Host selected, PIN set and unlocked - proceeding to host flow');
        setAppState('host');
      }
    } else {
      // JOIN: Only route to join if explicitly selected
      setAppState('join');
    }
  };

  const handlePinCreated = async () => {
    console.log('[APP] PIN created successfully - setting pinSet=true, pinUnlocked=true and routing to host');
    // PIN GATE STABILITY: Mark PIN as unlocked for this session after creation
    // Note: pinSet is already true (set by PinService.setPin())
    setPinUnlocked(true);
    isManuallyLockedRef.current = false; // Clear manual lock flag
    // Route to host flow - do NOT re-run clean-slate reset
    setAppState('host');
  };

  const handleStartOver = async () => {
    console.log('[APP] START OVER pressed - clearing state and returning to alignment gate');
    // Explicit user reset - bypass bootstrap guard
    hasBootstrapped.current = true; // Allow cleanup for explicit reset
    // Clear all state
    await PinService.clearPairingStateLocalOnly();
    await PinService.clearPin();
    await PinService.clearRole();
    // Reset session state
    setPinUnlocked(false);
    isManuallyLockedRef.current = false;
    setShowHostPinGate(false);
    // Return to alignment gate
    setAppState('alignment_gate');
  };

  const handleHostPinComplete = async (pin: string) => {
    // Use universal PIN verification (validates 4 digits)
    const isValid = await PinService.verifyPin(pin);
    if (isValid) {
      console.log('[APP] Host PIN verified - proceeding to app');
      // PIN GATE STABILITY: Mark PIN as unlocked for this session
      setPinUnlocked(true);
      isManuallyLockedRef.current = false; // Clear manual lock flag
      setShowHostPinGate(false);
      setHostPinPadShake(false);
      // Continue with normal app flow
      await initializeApp();
    } else {
      // Wrong PIN - shake and show error
      console.log('[APP] Host PIN incorrect - shaking and showing error');
      setHostPinPadShake(true);
      setTimeout(() => setHostPinPadShake(false), 300);
      // Keep showing gate (PinPad will show "Wrong PIN" and clear)
    }
  };

  const handleHostPinCancel = () => {
    // On cancel, exit app or go back
    setShowHostPinGate(false);
    setAppState('alignment_gate');
  };

  // Host PIN Gate - shown on app launch for hosts
  if (showHostPinGate || appState === 'host_pin_gate') {
    console.log('[ROUTING] Rendering: host_pin_gate');
    return (
      <SafeAreaProvider>
        <View style={styles.container}>
          <PinPad
            onComplete={handleHostPinComplete}
            onCancel={handleHostPinCancel}
            title="ENTER SECURITY PIN"
            shouldShake={hostPinPadShake}
          />
        </View>
      </SafeAreaProvider>
    );
  }

  // Emergency PIN Entry Screen (from long-press)
  if (showPinPad) {
    console.log('[ROUTING] Rendering: emergency_pin');
    return (
      <SafeAreaProvider>
        <View style={styles.container}>
          <PinPad
            onComplete={handlePinComplete}
            onCancel={handleEmergencyUnlock}
            title="EMERGENCY OVERRIDE"
          />
        </View>
      </SafeAreaProvider>
    );
  }

  // Create PIN Screen - shown before role gate for hosts without PIN
  // SINGLE SOURCE OF TRUTH: If role === 'HOST' AND pinSet === false → render ONLY CreatePinScreen
  if (appState === 'create_pin') {
    console.log('[ROUTING] Rendering: create_pin');
    return (
      <SafeAreaProvider>
        <CreatePinScreen 
          onPinCreated={handlePinCreated}
          onStartOver={handleStartOver}
        />
      </SafeAreaProvider>
    );
  }

  // Alignment Gate - shown if no role is persisted
  if (appState === 'alignment_gate') {
    console.log('[ROUTING] Rendering: alignment_gate');
    return (
      <SafeAreaProvider>
        <AlignmentGate 
          onSelectRole={handleRoleSelected}
          onResumeCheck={checkHostResume}
        />
      </SafeAreaProvider>
    );
  }

  // Host Generator - HOST role (generates 6-digit code)
  if (appState === 'host') {
    console.log('[ROUTING] Rendering: host');
    return (
      <SafeAreaProvider>
        <HostGenerator 
          onExit={() => {
            // Reset to alignment gate
            setAppState('alignment_gate');
          }}
          onAppLock={async () => {
            // ASYNC HOST COMMIT & EXIT: CommandCenter.handleAppLock already awaited the Supabase commit
            // This callback is called AFTER the commit completes, so we can exit immediately
            console.log('[APP] APP LOCK pressed on Host device - commit already completed, locking and exiting');
            
            // Lock PIN gate
            setPinUnlocked(false);
            isManuallyLockedRef.current = true;
            
            // Exit app immediately (commit already completed in CommandCenter)
            console.log('[APP] Commit confirmed - closing app');
            const { BackHandler } = require('react-native');
            BackHandler.exitApp();
          }}
        />
      </SafeAreaProvider>
    );
  }

  // Join Receiver - JOIN role (enters 6-digit code)
  // ROUTING GUARD: Only render join if role is explicitly JOIN (never for HOST)
  // Note: Role check happens in initializeApp() - if role is HOST, it will never set appState to 'join'
  if (appState === 'join') {
    console.log('[ROUTING] Rendering: join');
    return (
      <SafeAreaProvider>
        <JoinReceiver onPaired={handlePaired} onExit={() => setAppState('alignment_gate')} />
      </SafeAreaProvider>
    );
  }

  // Silent mode - MateView (MIRROR MATE: LINKED)
  // MainScreen shows MateView with emergency PIN via long-press
  // APP LOCK is now exclusively in AdminModeOverlay (accessible via long-press + PIN)
  if (kidId && appState === 'silent') {
    console.log('[ROUTING] Rendering: silent (kidId:', kidId, ')');
    return (
      <SafeAreaProvider>
        <MainScreen
          kidId={kidId}
          onUnlock={handleEmergencyUnlock}
          onShowPinPad={() => setShowPinPad(true)}
        />
      </SafeAreaProvider>
    );
  }

  // Fallback - black screen (should never reach here with state recovery)
  console.log('[APP] FALLBACK: Rendering black screen - this should not happen!');
  return (
    <SafeAreaProvider>
      <View style={styles.container} />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    
  },
});
