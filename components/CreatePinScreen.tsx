import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PinService } from '../services/pinService';
import { PairingService } from '../services/pairingService';
import { MirrorMateLogo } from './MirrorMateLogo';

interface CreatePinScreenProps {
  onPinCreated: () => void;
  onStartOver?: () => void; // Callback to reset and return to alignment_gate
}

export const CreatePinScreen: React.FC<CreatePinScreenProps> = ({ onPinCreated, onStartOver }) => {
  const [step, setStep] = useState<'create' | 'confirm'>('create');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInput>(null);

  const current = step === 'create' ? pin : confirmPin;

  const shake = () => {
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 8, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -8, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 60, useNativeDriver: true }),
    ]).start();
  };

  // Auto-focus input on mount and when step changes
  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, [step]);

  // Auto-transition to confirm when PIN reaches 4 digits
  useEffect(() => {
    if (step === 'create' && pin.length === 4) {
      setStep('confirm');
      setConfirmPin(''); // Reset confirm PIN
      setError('');
    }
  }, [pin, step]);

  // Auto-submit when confirm PIN matches and reaches 4 digits
  useEffect(() => {
    if (step === 'confirm' && confirmPin.length === 4) {
      if (confirmPin === pin) {
        // Match - auto-submit after brief delay
        const timer = setTimeout(async () => {
          try {
            // Save PIN (validates 4 digits internally)
            await PinService.setPin(pin);

            // Store role as HOST before proceeding
            await PinService.storeIsHost(true);

            // Create pairing code after PIN and role are set
            const pairingResult = await PairingService.createPairingCode();
            if (!pairingResult.success) {
              console.error('[CreatePinScreen] Failed to create pairing code:', pairingResult.error);
              // Non-critical: continue even if pairing code creation fails
            }

            // Sync PIN hash to device_links if pairing/device link exists
            const pairingId = await PinService.getPairingId();
            const deviceLinkId = await PinService.getDeviceLinkId();
            const id = pairingId || deviceLinkId;
            
            if (id) {
              await PinService.syncPinHashToDeviceLink(id);
            }

            // PIN created successfully
            onPinCreated();
          } catch (e) {
            console.error('[CreatePinScreen] PIN save failed:', e);
            setError('FAILED TO SAVE PIN');
            shake();
            setPin('');
            setConfirmPin('');
            setStep('create');
          }
        }, 300);
        return () => clearTimeout(timer);
      } else {
        // Mismatch - show error and reset
        setError('PINs do not match');
        shake();
        setPin('');
        setConfirmPin('');
        setStep('create');
      }
    }
  }, [confirmPin, pin, step, onPinCreated]);

  const handleChangeText = (text: string) => {
    // Only allow numeric input, max 4 digits
    const sanitized = text.replace(/\D/g, '').slice(0, 4);
    setError('');
    
    if (step === 'create') {
      setPin(sanitized);
    } else {
      setConfirmPin(sanitized);
    }
  };

  const handleSubmit = () => {
    if (step === 'create' && pin.length === 4) {
      // Should already transition via useEffect, but handle edge case
      setStep('confirm');
      setConfirmPin('');
    } else if (step === 'confirm' && confirmPin.length === 4 && confirmPin === pin) {
      // Trigger the useEffect to handle submission
      // The useEffect will handle the async PIN save
    }
  };

  const handleConfirmPin = async () => {
    if (pin.length !== 4 || confirmPin.length !== 4 || pin !== confirmPin) {
      return;
    }

    try {
      // Save PIN (validates 4 digits internally)
      await PinService.setPin(pin);

      // Store role as HOST before proceeding
      await PinService.storeIsHost(true);

      // Create pairing code after PIN and role are set
      const pairingResult = await PairingService.createPairingCode();
      if (!pairingResult.success) {
        console.error('[CreatePinScreen] Failed to create pairing code:', pairingResult.error);
        // Non-critical: continue even if pairing code creation fails
      }

      // Sync PIN hash to device_links if pairing/device link exists
      const pairingId = await PinService.getPairingId();
      const deviceLinkId = await PinService.getDeviceLinkId();
      const id = pairingId || deviceLinkId;
      
      if (id) {
        await PinService.syncPinHashToDeviceLink(id);
      }

      // PIN created successfully - callback will set pinUnlocked=true in App.tsx
      onPinCreated();
    } catch (e) {
      console.error('[CreatePinScreen] PIN save failed:', e);
      setError('FAILED TO SAVE PIN');
      shake();
      // Reset to create step on error
      setPin('');
      setConfirmPin('');
      setStep('create');
    }
  };

  const handleStartOver = async () => {
    // Clear PIN state
    await PinService.clearPairingStateLocalOnly();
    await PinService.clearPin();
    
    // Reset local state
    setPin('');
    setConfirmPin('');
    setStep('create');
    setError('');

    // Call callback to return to alignment_gate
    if (onStartOver) {
      onStartOver();
    }
  };

  const canConfirm = step === 'confirm' && pin === confirmPin && pin.length === 4 && confirmPin.length === 4;

  return (
    <KeyboardAvoidingView 
      style={[styles.root, { paddingBottom: insets.bottom + 20 }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <MirrorMateLogo />

      <Text style={styles.title}>CREATE YOUR SECURITY PIN</Text>

      <Text style={styles.body}>
        This PIN unlocks the app on your device and enables emergency access on the paired device.
      </Text>

      <Animated.View style={[styles.dots, { transform: [{ translateX: shakeAnim }] }]}>
        {[0, 1, 2, 3].map(i => (
          <View
            key={i}
            style={[styles.dot, i < current.length && styles.dotFilled]}
          />
        ))}
      </Animated.View>

      <Text style={styles.step}>
        {step === 'create' ? 'ENTER PIN' : 'CONFIRM PIN'}
      </Text>

      {!!error && <Text style={styles.error}>{error}</Text>}

      {/* CONFIRM PIN Button - Always visible when ready */}
      {canConfirm && (
        <TouchableOpacity style={styles.confirmButton} onPress={handleConfirmPin}>
          <Text style={styles.confirmButtonText}>CONFIRM PIN</Text>
        </TouchableOpacity>
      )}

      {/* Hidden TextInput for system keyboard */}
      <TextInput
        ref={inputRef}
        style={styles.hiddenInput}
        value={current}
        onChangeText={handleChangeText}
        onSubmitEditing={handleSubmit}
        keyboardType="number-pad"
        returnKeyType="done"
        maxLength={4}
        autoFocus={true}
        secureTextEntry={false}
      />

      {/* START OVER Button - K.I.S.S. escape hatch */}
      <TouchableOpacity style={styles.startOverButton} onPress={handleStartOver}>
        <Text style={styles.startOverText}>START OVER</Text>
      </TouchableOpacity>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  title: {
    color: '#FF00FF',
    fontSize: 20,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    marginTop: 20,
    textAlign: 'center',
  },
  body: {
    color: '#FFF',
    fontSize: 14,
    textAlign: 'center',
    marginVertical: 20,
    lineHeight: 20,
  },
  dots: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 12,
  },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#FF00FF',
  },
  dotFilled: {
    backgroundColor: '#FF00FF',
  },
  step: {
    color: '#FFF',
    fontSize: 12,
    marginBottom: 8,
    letterSpacing: 1,
  },
  error: {
    color: '#FF00FF',
    marginBottom: 8,
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    width: 0,
    height: 0,
  },
  confirmButton: {
    marginTop: 20,
    marginBottom: 10,
    backgroundColor: '#FF00FF',
    paddingVertical: 16,
    paddingHorizontal: 50,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#FF00FF',
  },
  confirmButtonText: {
    color: '#000',
    fontSize: 16,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  startOverButton: {
    marginTop: 20,
    paddingVertical: 8,
    paddingHorizontal: 20,
  },
  startOverText: {
    color: '#999999',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    textDecorationLine: 'underline',
    textAlign: 'center',
  },
});
