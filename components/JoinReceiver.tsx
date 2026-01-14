import React, { useState, useRef, useEffect } from 'react';
import { View, Text, TextInput, StyleSheet, Platform, Animated, Vibration, AppState as RNAppState, AppStateStatus, TouchableOpacity, KeyboardAvoidingView, BackHandler, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PairingService } from '../services/pairingService';
import { PackageScannerService } from '../services/packageScanner';
import { PinService } from '../services/pinService';
import { MirrorMateLogo } from './MirrorMateLogo';
import { BlockStateProbe } from './BlockStateProbe';

// Cache Buster: Verify newest code is running
console.log("CURRENT_VERSION: 2.0_NUMERIC");

interface JoinReceiverProps {
  onPaired: (kidId: string) => void;
  onExit?: () => void;
}

export const JoinReceiver: React.FC<JoinReceiverProps> = ({ onPaired, onExit }) => {
  const [code, setCode] = useState<string>('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [isPairing, setIsPairing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [pairingStatus, setPairingStatus] = useState<'entering' | 'syncing' | 'paired'>('entering');
  const [kidId, setKidId] = useState<string | null>(null);
  const inputRefs = useRef<(TextInput | null)[]>([]);
  const shakeAnimation = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();

  // Zero-Tap Trigger: Listen for 6 digits and auto-fire
  useEffect(() => {
    if (code.length === 6 && !isPairing) {
      console.log("[JOIN] 6 digits detected, firing handlePair...");
      handlePair(code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Auto-focus first input on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  // Clean Slate: Clear code state on unmount or background
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'background' || nextAppState === 'inactive') {
        setCode('');
        setDigits(['', '', '', '', '', '']);
        setErrorMessage('');
      }
    };

    const subscription = RNAppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
      setCode('');
      setDigits(['', '', '', '', '', '']);
      setErrorMessage('');
    };
  }, []);

  const shake = () => {
    Animated.sequence([
      Animated.timing(shakeAnimation, {
        toValue: 10,
        duration: 50,
        useNativeDriver: true,
      }),
      Animated.timing(shakeAnimation, {
        toValue: -10,
        duration: 50,
        useNativeDriver: true,
      }),
      Animated.timing(shakeAnimation, {
        toValue: 10,
        duration: 50,
        useNativeDriver: true,
      }),
      Animated.timing(shakeAnimation, {
        toValue: 0,
        duration: 50,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const handlePair = async (pairingCode?: string) => {
    // Sanitize: digits only
    const rawCode = pairingCode || code || digits.join('');
    const codeToUse = rawCode.replace(/\D/g, '');
    if (codeToUse.length !== 6) {
      return;
    }
    handlePairWithCode(codeToUse);
  };

  const handleDigitChange = (index: number, value: string) => {
    // Sanitize: digits only (no letters)
    const sanitized = value.replace(/\D/g, '').slice(0, 1);
    
    const newDigits = [...digits];
    newDigits[index] = sanitized;
    
    const completeCode = newDigits.join('');
    
    setDigits(newDigits);
    setCode(completeCode);

    if (sanitized && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePairWithCode = async (code: string) => {
    // Sanitize: digits only
    const sanitizedCode = code.replace(/\D/g, '');
    if (sanitizedCode.length !== 6) {
      return;
    }

    setIsPairing(true);
    setErrorMessage('');
    
    console.log("[JOIN] handlePairWithCode called with code:", sanitizedCode);
    
    try {
      // DIRECTIVE 9: Generate fresh UUID per pairing session (not persistent device ID)
      const { generateUUID, getDeviceName } = await import('../services/deviceService');
      const { supabase } = await import('../services/supabase');
      
      const joinUuid = generateUUID(); // Fresh UUID per pairing session
      const deviceName = await getDeviceName();
      
      console.log("[JOIN] HANDSHAKE: Writing kid_id UUID to device_links...");
      const { data, error } = await supabase
        .from('device_links')
        .update({ 
          kid_id: joinUuid, 
          device_name: deviceName,
          status: 'paired' 
        })
        .eq('pairing_code', sanitizedCode)
        .eq('status', 'active')
        .select();
      
      if (error || !data || data.length === 0) {
        console.log("[JOIN] Write error:", error);
        Vibration.vibrate(100);
        setErrorMessage('CODE NOT FOUND/EXPIRED');
        shake();
        setCode('');
        setDigits(['', '', '', '', '', '']);
        setIsPairing(false);
        inputRefs.current[0]?.focus();
        setTimeout(() => setErrorMessage(''), 3000);
        return;
      }
      
      console.log("Joiner: kid_id written", data);
      
      // Store pairing state
      const deviceLinkId = data[0].id;
      await PinService.storeDeviceLinkId(deviceLinkId);
      await PinService.setJoinId(joinUuid);
      await PinService.storeIsHost(false);
      if (data[0].parent_id) {
        await PinService.storeHostId(data[0].parent_id);
      }
      
      // DIRECTIVE v2.1: Instrumentation log after pairing succeeds
      console.log("[JOIN] kid_id used:", joinUuid, "device_link_id:", deviceLinkId);
      
      // DIRECTIVE v2.1: Stop Join bounce - show "Syncing Apps..." screen
      setPairingStatus('syncing');
      setKidId(joinUuid);
      
      // V8.0: STEP B - Scan with kid_id UUID (must await)
      console.log("[JOIN] HANDSHAKE: Starting scan with kid_id UUID...");
      await PackageScannerService.syncPackagesToSupabase(joinUuid, true); // pass UUID
      console.log("Joiner: apps synced");
      
      // Sync host PIN hash to join device (for emergency admin mode)
      await PinService.syncPinHashFromDbToJoin(joinUuid);
      
      // DIRECTIVE v2.1: Stop Join bounce - show "Paired" screen instead of exiting
      // Navigate to paired state (still in-app, not ghosting)
      console.log("[JOIN] HANDSHAKE: Write and scan complete - showing paired screen");
      setPairingStatus('paired');
    } catch (error: any) {
      console.log("[JOIN] Exception in handlePairWithCode:", error);
      
      // AUTO-HEALING: Exception during handshake -> AUTO-RESET and route to RoleGate
      console.log("[AUTO-HEAL] JOIN: Exception during handshake - auto-resetting and routing to Alignment Gate");
      await PairingService.resetLocalPairingState();
      if (onExit) {
        onExit();
      }
      return;
    }
  };

  const handleKeyPress = (index: number, key: string) => {
    // UNIVERSAL KEYBOARD & BACKSPACE: Handle Backspace to clear previous slot and move back
    if (key === 'Backspace') {
      if (digits[index]) {
        // Current slot has a value - clear it
        const newDigits = [...digits];
        newDigits[index] = '';
        setDigits(newDigits);
        const completeCode = newDigits.join('');
        setCode(completeCode);
      } else if (index > 0) {
        // Current slot is empty - move to previous slot and clear it
        const newDigits = [...digits];
        newDigits[index - 1] = '';
        setDigits(newDigits);
        const completeCode = newDigits.join('');
        setCode(completeCode);
        inputRefs.current[index - 1]?.focus();
      }
    }
  };

  const handleReset = async () => {
    // WIN98 BUTTON SEMANTICS: Local-only reset + route to RoleGate
    await PairingService.resetLocalPairingState();
    
    // Route back to alignment gate
    if (onExit) {
      onExit();
    }
  };

  // DIRECTIVE v2.1: Syncing Apps screen
  if (pairingStatus === 'syncing') {
    return (
      <View style={styles.container}>
        <View style={styles.topSection}>
          <MirrorMateLogo />
          <Text style={styles.header}>SYNCING APPS...</Text>
          <Text style={styles.pairingText}>Please wait while we scan your device</Text>
        </View>
      </View>
    );
  }

  // DIRECTIVE v2.1: Paired screen (still in-app)
  if (pairingStatus === 'paired' && kidId) {
    return (
      <View style={styles.container}>
        <ScrollView 
          style={styles.scrollContainer}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topSection}>
            <MirrorMateLogo />
            <Text style={styles.header}>PAIRED</Text>
            <Text style={styles.pairingText}>Mirror connection established</Text>
            
            {/* Block State Probe - Join-only debug UI */}
            <BlockStateProbe visible={true} />
            
            <TouchableOpacity 
              style={styles.pairedButton}
              onPress={() => {
                // GHOST MODE: Immediately background/minimize app and return to home screen
                // State is already persisted via PinService during pairing flow
                // Accessibility service remains active as system service
                console.log("[JOIN] CONTINUE pressed - ghosting app and returning to home screen");
                BackHandler.exitApp();
              }}
            >
              <Text style={styles.pairedButtonText}>CONTINUE</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView 
      style={styles.container}
      behavior="padding"
      keyboardVerticalOffset={60}
    >
      <TouchableOpacity 
        style={[styles.exitButton, { top: insets.top + 24, right: 16 }]} 
        onPress={handleReset}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      >
        <Text style={styles.exitButtonText}>RESET</Text>
      </TouchableOpacity>
      
      {/* JOINER KEYBOARD SOVEREIGNTY: Input at top (high ground) */}
      <View style={styles.topSection}>
        <Text style={styles.header}>JOIN MIRROR</Text>
        
        <Animated.View
          style={[
            styles.otpContainer,
            { transform: [{ translateX: shakeAnimation }] }
          ]}
        >
          {digits.map((digit, index) => (
            <TextInput
              key={index}
              ref={(ref) => {
                inputRefs.current[index] = ref;
              }}
              style={styles.otpInput}
              value={digit}
              onChangeText={(value) => handleDigitChange(index, value)}
              onKeyPress={({ nativeEvent }) => handleKeyPress(index, nativeEvent.key)}
              onSubmitEditing={() => {
                // Submit when last digit is entered and code is complete
                if (index === 5 && code.length === 6) {
                  handlePair(code);
                }
              }}
              maxLength={1}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="number-pad"
              returnKeyType={index === 5 ? "done" : "next"}
              selectTextOnFocus
              editable={!isPairing}
            />
          ))}
        </Animated.View>

        {errorMessage ? (
          <Text style={styles.errorText}>{errorMessage}</Text>
        ) : null}

        {isPairing && (
          <Text style={styles.pairingText}>PAIRING...</Text>
        )}
      </View>
      
      {/* JOINER KEYBOARD SOVEREIGNTY: Logo at absolute bottom (footer) */}
      <View style={styles.logoContainer}>
        <MirrorMateLogo />
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    padding: 40,
    paddingTop: 60,
    alignItems: 'center',
  },
  topSection: {
    alignItems: 'center',
    width: '100%',
    marginTop: 12,
  },
  logoContainer: {
    marginBottom: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 40,
  },
  otpContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
    marginBottom: 30,
  },
  otpInput: {
    width: 40,
    height: 50,
    borderBottomWidth: 2,
    borderBottomColor: '#FF00FF',
    backgroundColor: 'transparent',
    color: '#FFFFFF',
    fontSize: 24,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    textAlign: 'center',
    textTransform: 'uppercase',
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
  pairingText: {
    color: '#FF00FF',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 20,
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
  pairedButton: {
    backgroundColor: '#FF00FF',
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: 4,
    marginTop: 30,
  },
  pairedButtonText: {
    color: '#000000',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
});

