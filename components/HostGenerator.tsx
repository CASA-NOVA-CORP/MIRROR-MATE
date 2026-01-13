import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Platform, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PairingService } from '../services/pairingService';
import { PinService } from '../services/pinService';
import { MirrorMateLogo } from './MirrorMateLogo';
import { CommandCenter } from './CommandCenter';
import { DeviceNamingScreen } from './DeviceNamingScreen';
import { supabase, DeviceLink } from '../services/supabase';

// Cache Buster: Verify newest code is running
console.log("CURRENT_VERSION: 2.0_NUMERIC");

interface HostGeneratorProps {
  onCodeGenerated?: (code: string) => void;
  onExit?: () => void;
  onAppLock?: () => void; // APP LOCK callback for Host devices
}

type PairingStatus = 'pending' | 'naming' | 'active';

export const HostGenerator: React.FC<HostGeneratorProps> = ({ onCodeGenerated, onExit, onAppLock }) => {
  const [code, setCode] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [pairingStatus, setPairingStatus] = useState<PairingStatus>('pending');
  const [joinId, setJoinId] = useState<string | null>(null);
  const [pairingId, setPairingId] = useState<string | null>(null);
  const [parentId, setParentId] = useState<string | null>(null);
  const subscriptionRef = useRef<any>(null);
  const pollIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    initializeHost();
    return () => {
      // Cleanup subscription, polling, and timeout on unmount
      if (subscriptionRef.current) {
        supabase.removeChannel(subscriptionRef.current);
      }
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  // Debug: Track code state changes
  useEffect(() => {
    console.log('[HOST] Code state changed:', {
      code,
      codeLength: code.length,
      isGenerating,
      error,
      pairingStatus
    });
  }, [code, isGenerating, error, pairingStatus]);

  const initializeHost = async () => {
    // CONDITIONAL GENERATION: Check if deviceLinkId exists - if so, load Command Center directly
    const storedDeviceLinkId = await PinService.getDeviceLinkId();
    const storedPairingId = await PinService.getPairingId();
    
    if (storedDeviceLinkId && storedPairingId) {
      // Check if pairing is still valid in Supabase
      const { data } = await supabase
        .from('device_links')
        .select('kid_id, status, parent_id')
        .eq('id', storedPairingId)
        .eq('status', 'paired')
        .single();
      
      if (data && data.kid_id) {
        // Already paired - go directly to active state (Command Center)
        // Get parent_id from the device_links record
        if (data.parent_id) {
          setParentId(data.parent_id);
          console.log('[HOST] CONDITIONAL GENERATION: Using parent_id from device_links:', data.parent_id);
          // Persist parentId locally
          await PinService.storeHostId(data.parent_id);
        } else {
          // Fallback: try to get from stored Host ID, or use TEMP_HOST_ID
          const storedHostId = await PinService.getHostId();
          const fallbackParentId = storedHostId || 'TEMP_HOST_ID';
          setParentId(fallbackParentId);
          console.log('[HOST] CONDITIONAL GENERATION: Using fallback parent_id from storage:', fallbackParentId);
        }
        
        setJoinId(data.kid_id);
        setPairingStatus('active');
        setPairingId(storedPairingId);
        console.log('[HOST] CONDITIONAL GENERATION: deviceLinkId exists - loading Command Center directly');
        return;
      }
    }

    // CONDITIONAL GENERATION: Only generate code if deviceLinkId is null
    if (!storedDeviceLinkId) {
      console.log('[HOST] CONDITIONAL GENERATION: deviceLinkId is null - generating new pairing code');
      // Not paired - generate code and start listening
      await generateCode();
    } else {
      console.log('[HOST] CONDITIONAL GENERATION: deviceLinkId exists but pairing not found - may need reset');
      // DeviceLinkId exists but pairing not found - this is an edge case
      // Could happen if DB was cleared but local storage wasn't
      // For now, generate a new code
      await generateCode();
    }
  };

  const generateCode = async () => {
    // Don't regenerate if code already exists (prevent re-render regeneration)
    if (code && pairingId) {
      console.log('[HOST] Code already exists, not regenerating');
      return;
    }

    setIsGenerating(true);
    setError('');

    try {
      // FORCE ROLE VALIDATION: Ensure role is set before calling createPairingCode
      const currentRole = await PinService.getRole();
      if (currentRole !== 'HOST') {
        console.log('[HOST] Role not set, setting role=HOST before code generation');
        await PinService.setRole('HOST');
      }

      console.log('[HOST] Calling createPairingCode (uses auth.uid() or TEMP_HOST_ID as parent_id)');

      const result = await PairingService.createPairingCode();
      console.log('[HOST] createPairingCode result:', {
        success: result.success,
        code: result.code,
        pairingId: result.pairingId,
        error: result.error
      });

      if (result.success && result.code && result.pairingId && result.parentId) {
        const pairingId = result.pairingId; // Extract for type narrowing
        const parentId = result.parentId;
        const code = result.code;
        
        console.log('[HOST] Successfully generated code:', code);
        console.log('[HOST] Using parentId from PairingService:', parentId);
        
        // Use parentId from PairingService (no fallback logic here)
        setParentId(parentId);
        setPairingId(pairingId);
        
        // Persist parentId locally for downstream screens
        await PinService.storeHostId(parentId);
        
        console.log('[HOST] TRUTH-ANCHORED: Establishing subscription BEFORE showing code');
        // TRUTH-ANCHORED: Subscribe BEFORE showing code to ensure no missed mutations
        // This prevents "late listener" dead zones where the mutation happens before subscription is ready
        startPairingListener(pairingId, code);
        
        // TRUTH-ANCHORED: Only show code AFTER subscription is established
        console.log('[HOST] Subscription established, now displaying code');
        setCode(code);
        
        console.log('[HOST] Code state set, pairingId:', pairingId, 'parentId:', parentId);
        if (onCodeGenerated) {
          onCodeGenerated(code);
        }
      } else {
        const errorMsg = result.error || 'Failed to generate code';
        console.error('[HOST] Failed to generate code. Result:', {
          success: result.success,
          hasCode: !!result.code,
          hasPairingId: !!result.pairingId,
          hasParentId: !!result.parentId,
          error: result.error
        });
        
        // AUTH TRUTH: Show friendly blocking UI for AUTH_REQUIRED
        if (result.error === 'AUTH_REQUIRED') {
          setError('AUTH_REQUIRED');
        } else {
          setError(errorMsg);
        }
      }
    } catch (err: any) {
      console.error('[HOST] Exception in generateCode:', err);
      setError(err.message || 'Failed to generate code');
    } finally {
      setIsGenerating(false);
    }
  };

  const startPairingListener = (deviceLinkId: string, pairingCode: string) => {
    console.log('[HOST] Starting pairing listener for device_link_id:', deviceLinkId, 'pairing_code:', pairingCode);
    
    // Clean up existing subscription and polling if any
    if (subscriptionRef.current) {
      supabase.removeChannel(subscriptionRef.current);
    }
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    let isPairingComplete = false;
    let hasClaimed = false;
    
    // Get stored Host ID (will be set during code generation)
    const getHostId = async () => {
      const stored = await PinService.getHostId();
      return stored || 'TEMP_HOST_ID';
    };

    // V7.8: PHASE 1 - Detect & Claim (DO NOT NAVIGATE)
    const handlePhase1Claim = async (pairingId: string, kidId: string) => {
      if (hasClaimed) {
        console.log('[HOST] Already claimed, skipping Phase 1');
        return;
      }
      
      console.log('HANDSHAKE: Joiner Detected — Claiming');
      hasClaimed = true;
      
      // Get the actual Host ID
      const actualHostId = await getHostId();
      
      // Claim ownership
      const { error: claimError } = await supabase
        .from('device_links')
        .update({ parent_id: actualHostId })
        .eq('id', pairingId)
        .not('kid_id', 'is', null); // Only claim if kid_id is set
      
      if (claimError) {
        console.error('[HOST] PHASE 1 FAILED: Claim error:', claimError);
        hasClaimed = false; // Allow retry
        return;
      }
      
      console.log('[HOST] PHASE 1 SUCCESS: Ownership claimed, waiting for echo...');
    };

    // V8.0: PHASE 2 - Echo Confirm, Fetch Apps, Navigate
    const handlePhase2Navigate = async (pairingId: string, kidId: string) => {
      if (isPairingComplete) {
        console.log('[HOST] Already navigated, ignoring duplicate event');
        return;
      }
      isPairingComplete = true;
      
      console.log('HANDSHAKE: Claim Confirmed');
      
      // Get device name and verify parent_id from the record
      const actualHostId = await getHostId();
      const { data: pairingData } = await supabase
        .from('device_links')
        .select('device_name, parent_id')
        .eq('id', pairingId)
        .single();
      
      // Verify parent_id matches (echo confirmation)
      if (pairingData?.parent_id !== actualHostId) {
        console.error('[HOST] PHASE 2 FAILED: parent_id mismatch. Expected:', actualHostId, 'Got:', pairingData?.parent_id);
        isPairingComplete = false;
        return;
      }
      
      // V8.0: Fetch apps with kid_id UUID - exit spinner on confirmed apps fetch
      console.log('[HOST] Fetching apps with kid_id UUID:', kidId);
      const { data: apps, error: fetchError } = await supabase
        .from('kid_apps')
        .select('*')
        .eq('kid_id', kidId); // use UUID
      
      if (fetchError || !apps || apps.length === 0) {
        console.log("Host: apps fetch fail", fetchError);
        // Don't navigate if no apps - keep waiting (spinner continues)
        isPairingComplete = false;
        return;
      }
      
      console.log("Host: apps fetched", apps.length, "apps");
      
      const deviceName = pairingData?.device_name || 'UNNAMED DEVICE';
      
      // Set parentId state
      setParentId(actualHostId);
      await PinService.storeHostId(actualHostId);

      // Persist pairing data
      await PinService.setPairingId(pairingId);
      await PinService.setJoinId(kidId);
      await PinService.setRole('HOST');
      
      // Sync host PIN hash to join device (for emergency admin mode)
      await PinService.syncPinHashToDeviceLink(pairingId);
      
      // Transition to naming screen first
      setJoinId(kidId);
      setPairingStatus('naming');
      
      // Clean up subscription, polling, and timeout
      if (subscriptionRef.current) {
        supabase.removeChannel(subscriptionRef.current);
        subscriptionRef.current = null;
      }
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };

    // Subscribe to specific device_links.id row
    console.log('[HOST] Setting up Realtime subscription for device_links.id:', deviceLinkId);
    const channel = supabase
      .channel(`host-pairing-${deviceLinkId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'device_links',
          filter: `id=eq.${deviceLinkId}`,
        },
        async (payload) => {
          const updated = payload.new as DeviceLink;
          
          // AUTO-HEALING: Listen for expired or cancelled status -> AUTO-RESET locally and route to RoleGate
          if (updated.status === 'cancelled' || updated.status === 'expired') {
            console.log('[AUTO-HEAL] HOST: Detected cancelled/expired status via Realtime - auto-resetting');
            // Clean up subscription, polling, and timeout
            if (subscriptionRef.current) {
              supabase.removeChannel(subscriptionRef.current);
              subscriptionRef.current = null;
            }
            if (pollIntervalRef.current) {
              clearInterval(pollIntervalRef.current);
              pollIntervalRef.current = null;
            }
            if (timeoutRef.current) {
              clearTimeout(timeoutRef.current);
              timeoutRef.current = null;
            }
            // Reset local state and route to Alignment Gate
            await PairingService.resetLocalPairingState();
            if (onExit) {
              onExit();
            }
            return;
          }
          
          // V7.8: Two-Phase Handshake Logic
          if (updated.kid_id !== null && updated.kid_id !== undefined) {
            const kidId = updated.kid_id;
            const actualHostId = await getHostId();
            
            // PHASE 1: Detect & Claim (kid_id exists AND parent_id === 'TEMP_HOST_ID')
            if (updated.parent_id === 'TEMP_HOST_ID' || updated.parent_id === null) {
              await handlePhase1Claim(updated.id, kidId);
              return; // DO NOT NAVIGATE - wait for Phase 2
            }
            
            // PHASE 2: Echo Confirm & Navigate (kid_id exists AND parent_id === HOST_UUID)
            if (updated.parent_id === actualHostId) {
              await handlePhase2Navigate(updated.id, kidId);
              return;
            }
          }
        }
      )
      .subscribe((status) => {
        console.log('[HOST] Realtime subscription status:', status);
      });

    subscriptionRef.current = channel;
    console.log('[HOST] Realtime subscription established. Channel:', `host-pairing-${deviceLinkId}`);

    // V7.8: Emergency Exit - 30-second timeout safety net
    // Use pairing_code parameter for fallback check
    timeoutRef.current = setTimeout(async () => {
      if (!isPairingComplete) {
        console.log('[HOST] EMERGENCY EXIT: Pairing timed out after 30 seconds');
        
        // FALLBACK CHECK: Query device_links by pairing_code before showing timeout
        if (pairingCode) {
          console.log('[HOST] FALLBACK CHECK: Querying device_links for pairing_code:', pairingCode);
          try {
            const { data: pairingData, error: queryError } = await supabase
              .from('device_links')
              .select('id, status, kid_id, parent_id, device_name')
              .eq('pairing_code', pairingCode)
              .single();
            
            if (!queryError && pairingData) {
              // Check if pairing actually completed
              if (pairingData.status === 'paired' && pairingData.kid_id) {
                console.log('[HOST] FALLBACK CHECK: Pairing is actually paired! Status:', pairingData.status, 'kid_id:', pairingData.kid_id);
                // Cancel timeout state - proceed to paired/connected
                isPairingComplete = true;
                
                // Get device name and verify parent_id from the record
                const actualHostId = await getHostId();
                
                // Verify parent_id matches (echo confirmation)
                if (pairingData.parent_id === actualHostId) {
                  console.log('[HOST] FALLBACK CHECK: parent_id matches, proceeding to paired state');
                  
                  // V8.0: Fetch apps with kid_id UUID - exit spinner on confirmed apps fetch
                  console.log('[HOST] Fetching apps with kid_id UUID:', pairingData.kid_id);
                  const { data: apps, error: fetchError } = await supabase
                    .from('kid_apps')
                    .select('*')
                    .eq('kid_id', pairingData.kid_id); // use UUID
                  
                  if (fetchError || !apps || apps.length === 0) {
                    console.log("Host: apps fetch fail", fetchError);
                    // Don't navigate if no apps - show timeout (spinner continues)
                    setError('PAIRING TIMED OUT — RETRY');
                    setIsGenerating(false);
                    return;
                  }
                  
                  console.log("Host: apps fetched", apps.length, "apps");
                  
                  const deviceName = pairingData.device_name || 'UNNAMED DEVICE';
                  
                  // Set parentId state
                  setParentId(actualHostId);
                  await PinService.storeHostId(actualHostId);

                  // Persist pairing data
                  await PinService.setPairingId(pairingData.id);
                  await PinService.setJoinId(pairingData.kid_id);
                  await PinService.setRole('HOST');
                  
                  // Sync host PIN hash to join device (for emergency admin mode)
                  await PinService.syncPinHashToDeviceLink(pairingData.id);
                  
                  // Transition to naming screen first
                  setJoinId(pairingData.kid_id);
                  setPairingStatus('naming');
                  
                  // Clean up subscription, polling, and timeout
                  if (subscriptionRef.current) {
                    supabase.removeChannel(subscriptionRef.current);
                    subscriptionRef.current = null;
                  }
                  if (pollIntervalRef.current) {
                    clearInterval(pollIntervalRef.current);
                    pollIntervalRef.current = null;
                  }
                  if (timeoutRef.current) {
                    clearTimeout(timeoutRef.current);
                    timeoutRef.current = null;
                  }
                  return; // Exit early - pairing succeeded
                } else {
                  console.log('[HOST] FALLBACK CHECK: parent_id mismatch. Expected:', actualHostId, 'Got:', pairingData.parent_id);
                }
              } else {
                console.log('[HOST] FALLBACK CHECK: Pairing not complete. Status:', pairingData.status, 'kid_id:', pairingData.kid_id);
              }
            } else {
              console.log('[HOST] FALLBACK CHECK: Query error or no data:', queryError);
            }
          } catch (err: any) {
            console.log('[HOST] FALLBACK CHECK: Exception during query:', err?.message);
          }
        }
        
        // If fallback check didn't find paired status, proceed with timeout UI
        console.log('[HOST] FALLBACK CHECK: No paired status found, showing timeout UI');
        setError('PAIRING TIMED OUT — RETRY');
        setIsGenerating(false);
        
        // Clean up
        if (subscriptionRef.current) {
          supabase.removeChannel(subscriptionRef.current);
          subscriptionRef.current = null;
        }
        if (pollIntervalRef.current) {
          clearInterval(pollIntervalRef.current);
          pollIntervalRef.current = null;
        }
        // Allow user to retry or regenerate code
      }
    }, 30000); // 30 seconds

    // Also poll periodically as fallback (every 5 seconds)
    console.log('[HOST] Starting fallback polling (every 5 seconds)...');
    pollIntervalRef.current = setInterval(async () => {
      if (!isPairingComplete) {
        await checkPairingStatus(deviceLinkId, handlePhase1Claim, handlePhase2Navigate, getHostId);
      } else {
        if (pollIntervalRef.current) {
          clearInterval(pollIntervalRef.current);
          pollIntervalRef.current = null;
        }
      }
    }, 5000);
  };

  const checkPairingStatus = async (
    deviceLinkId: string,
    handlePhase1: (pairingId: string, kidId: string) => Promise<void>,
    handlePhase2: (pairingId: string, kidId: string) => Promise<void>,
    getHostId: () => Promise<string>
  ) => {
    try {
      const { data, error } = await supabase
        .from('device_links')
        .select('*')
        .eq('id', deviceLinkId)
        .single();

      if (!error && data) {
        // AUTO-HEALING: Check for cancelled or expired status during polling
        if (data.status === 'cancelled' || data.status === 'expired') {
          console.log('[AUTO-HEAL] HOST: Detected cancelled/expired status via poll - auto-resetting');
          // Clean up subscription, polling, and timeout
          if (subscriptionRef.current) {
            supabase.removeChannel(subscriptionRef.current);
            subscriptionRef.current = null;
          }
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
          }
          // Reset local state and route to Alignment Gate
          await PairingService.resetLocalPairingState();
          if (onExit) {
            onExit();
          }
          return;
        }

        // V8.0: Two-Phase Handshake (Polling Fallback) - No loops, single check
        if (data.kid_id !== null && data.kid_id !== undefined) {
          const kidId = data.kid_id; // UUID
          const actualHostId = await getHostId();
          
          // PHASE 1: Detect & Claim
          if (data.parent_id === 'TEMP_HOST_ID' || data.parent_id === null) {
            await handlePhase1(data.id, kidId);
            return;
          }
          
          // PHASE 2: Echo Confirm, Fetch Apps, Navigate
          if (data.parent_id === actualHostId) {
            await handlePhase2(data.id, kidId);
            return;
          }
        }
      } else if (error) {
        // Only log errors that aren't "not found" (which is expected while waiting)
        if (error.code !== 'PGRST116') {
          console.log('[HOST] Poll check error (non-critical):', error.message);
        }
      }
    } catch (err: any) {
      // Ignore errors - pairing not complete yet
      console.log('[HOST] Poll check exception (non-critical):', err?.message);
    }
  };

  const handleReset = async () => {
    console.log('[HOST] RESET button pressed - local-only reset');
    
    // WIN98 BUTTON SEMANTICS: Local-only reset + route to RoleGate
    // Host reset implies new pairing session (fresh code generated when HOST is selected again)
    await PairingService.resetLocalPairingState();
    
    // Route back to alignment gate
    if (onExit) {
      onExit();
    }
  };

  // Device Naming Screen (after pairing, before Command Center)
  if (pairingStatus === 'naming' && pairingId) {
    return (
      <DeviceNamingScreen
        deviceLinkId={pairingId}
        onSave={() => {
          console.log('[HOST] Device name saved, transitioning to Command Center');
          setPairingStatus('active');
        }}
        onExit={handleReset}
      />
    );
  }

  // Command Center (Active State)
  if (pairingStatus === 'active' && parentId) {
    return (
      <CommandCenter parentId={parentId} onExit={onAppLock || onExit} />
    );
  }

  // Waiting Room (Pending State)
  return (
    <View style={styles.container}>
      <TouchableOpacity 
        style={[styles.exitButton, { top: insets.top + 12, right: 16 }]} 
        onPress={handleReset}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      >
        <Text style={styles.exitButtonText}>RESET</Text>
      </TouchableOpacity>
      <MirrorMateLogo />
      
      <Text style={styles.header}>MIRROR HOSTING</Text>
      
      {isGenerating ? (
        <Text style={styles.generatingText}>GENERATING CODE...</Text>
      ) : error === 'AUTH_REQUIRED' ? (
        <View style={styles.authRequiredContainer}>
          <Text style={styles.authRequiredText}>PLEASE SIGN IN</Text>
          <Text style={styles.authRequiredSubtext}>
            Authentication is required to generate pairing codes.
          </Text>
          <TouchableOpacity 
            style={styles.retryButton} 
            onPress={generateCode}
          >
            <Text style={styles.retryButtonText}>RETRY</Text>
          </TouchableOpacity>
        </View>
      ) : error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : (
        <View style={styles.codeContainer}>
          <Text style={styles.codeText}>{code}</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  commandCenterContainer: {
    flex: 1,
    backgroundColor: '#000000',
  },
  exitButton: {
    position: 'absolute',
    backgroundColor: '#C0C0C0',
    borderWidth: 2,
    borderTopColor: '#FFFFFF',
    borderLeftColor: '#FFFFFF',
    borderRightColor: '#808080',
    borderBottomColor: '#808080',
    paddingVertical: 4,
    paddingHorizontal: 8,
    zIndex: 1000,
  },
  exitButtonText: {
    color: '#000000',
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
  },
  header: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginTop: 40,
    marginBottom: 40,
  },
  codeContainer: {
    marginTop: 20,
  },
  codeText: {
    color: '#FF00FF',
    fontSize: 48,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 8,
    textTransform: 'uppercase',
  },
  generatingText: {
    color: '#FF00FF',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 20,
  },
  errorText: {
    color: '#FF00FF',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 20,
    textAlign: 'center',
  },
  authRequiredContainer: {
    alignItems: 'center',
    marginTop: 20,
    paddingHorizontal: 40,
  },
  authRequiredText: {
    color: '#FF00FF',
    fontSize: 18,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 12,
    textAlign: 'center',
  },
  authRequiredSubtext: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 20,
  },
  retryButton: {
    marginTop: 20,
    backgroundColor: '#FF00FF',
    paddingVertical: 12,
    paddingHorizontal: 30,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#FF00FF',
  },
  retryButtonText: {
    color: '#000000',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
});

