import React, { useState, useRef, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Platform, Animated, Vibration, AppState as RNAppState, AppStateStatus, KeyboardAvoidingView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PairingService } from '../services/pairingService';
import { PackageScannerService } from '../services/packageScanner';
import { MirrorMateLogo } from './MirrorMateLogo';

interface PairingScreenProps {
  onPaired: (kidId: string) => void;
}

export const PairingScreen: React.FC<PairingScreenProps> = ({ onPaired }) => {
  // Variable Lockdown: Define code state at the top
  const [code, setCode] = useState<string>('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [isPairing, setIsPairing] = useState<boolean>(false);
  const [showConnected, setShowConnected] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const inputRefs = useRef<(TextInput | null)[]>([]);
  const shakeAnimation = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();

  // Zero-Tap Trigger: Listen for 6 digits and auto-fire
  useEffect(() => {
    if (code.length === 6 && !isPairing) {
      console.log("[MIRROR MATE] 6 digits detected, firing handlePair...");
      handlePair(code);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // Auto-focus first input on mount
  useEffect(() => {
    // Small delay to ensure component is fully mounted
    const timer = setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  // Clean Slate: Clear code state on unmount or background
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'background' || nextAppState === 'inactive') {
        // Clear code and digits when app goes to background
        setCode('');
        setDigits(['', '', '', '', '', '']);
        setErrorMessage('');
      }
    };

    const subscription = RNAppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
      // Clear code and digits on unmount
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
    const codeToUse = pairingCode || code || digits.join('').toUpperCase();
    if (codeToUse.length !== 6) {
      return;
    }
    handlePairWithCode(codeToUse);
  };

  const handleDigitChange = (index: number, value: string) => {
    // Only allow alphanumeric characters
    const sanitized = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 1);
    
    const newDigits = [...digits];
    newDigits[index] = sanitized;
    
    // Build complete code immediately
    const completeCode = newDigits.join('').toUpperCase();
    
    // Update both digits array and code state
    setDigits(newDigits);
    setCode(completeCode); // Sync code state for useEffect listener

    // Auto-advance to next input
    if (sanitized && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePairWithCode = async (code: string) => {
    if (code.length !== 6) {
      return;
    }

    setIsPairing(true);
    setErrorMessage('');
    
    // Get alignment_mode from stored intent and role resolution
    const { PinService } = await import('../services/pinService');
    const alignmentMode = await PinService.getIntent();
    const storedRole = await PinService.getRole(); // Variable mapping: isParent -> isHost
    
    // Role resolution: Determine if this is HOST (Generator) or JOINER (Receiver)
    const role = storedRole === 'HOST' ? 'HOST (Generator)' : 'JOINER (Receiver)';
    console.log(`[MIRROR MATE] ${role} attempting handshake with code: ${code}`);
    
    try {
      // Call enterPairingCode with code only (no alignmentMode parameter)
      const result = await PairingService.enterPairingCode(code);

      if (result.success && result.kidId) {
        // Use kid_id from result (maps to kid_id in device_links table)
        const kidId = result.kidId;
        console.log(`[MIRROR MATE] ${role} handshake successful. Kid ID:`, kidId);
        
        // Force trigger: Initial package scan and sync (await immediately)
        console.log("PAIRING: Starting Ghost scan for Kid ID:", kidId);
        await PackageScannerService.syncPackagesToSupabase(kidId);
        console.log("PAIRING: Ghost scan completed.");
        
        // Show "Connected!" message
        setShowConnected(true);
        
        // Wait 2 seconds then go to silent mode
        setTimeout(() => {
          if (kidId) {
            onPaired(kidId);
          }
        }, 2000);
      } else {
        // Error handling: vibrate, clear inputs (including code), stay on screen
        Vibration.vibrate(100);
        setErrorMessage(result.error || 'INVALID CODE');
        shake();
        setCode(''); // Clear code state
        setDigits(['', '', '', '', '', '']); // Clear digits array
        setIsPairing(false);
        // Focus first input
        inputRefs.current[0]?.focus();
        setTimeout(() => setErrorMessage(''), 3000);
      }
    } catch (error) {
      // Error handling: vibrate, clear inputs (including code), stay on screen
      Vibration.vibrate(100);
      setErrorMessage('PAIRING FAILED');
      shake();
      setCode(''); // Clear code state
      setDigits(['', '', '', '', '', '']); // Clear digits array
      setIsPairing(false);
      // Focus first input
      inputRefs.current[0]?.focus();
      setTimeout(() => setErrorMessage(''), 3000);
    }
  };

  const handleKeyPress = (index: number, key: string) => {
    // Handle backspace
    if (key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  if (showConnected) {
    return (
      <View style={styles.container}>
        <MirrorMateLogo />
        <Text style={styles.connectedText}>CONNECTED!</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView 
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.bottom : 0}
    >
      <MirrorMateLogo />
      
      <Text style={styles.header}>ENTER CODE</Text>
      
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
            autoCapitalize="characters"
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
    </KeyboardAvoidingView>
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
    borderBottomColor: '#FF00FF', // Neon-pink dotted line (solid border for React Native)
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
  connectedText: {
    color: '#FF00FF',
    fontSize: 24,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginTop: 30,
  },
});


