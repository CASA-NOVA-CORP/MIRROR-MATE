import React, { useState, useRef, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Platform, Animated, KeyboardAvoidingView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface PinPadProps {
  onComplete: (pin: string) => void;
  onCancel?: () => void;
  title?: string;
  shouldShake?: boolean; // Trigger shake animation
}

export const PinPad: React.FC<PinPadProps> = ({ 
  onComplete, 
  onCancel,
  title = 'ENTER PIN',
  shouldShake = false
}) => {
  const [pin, setPin] = useState<string>('');
  const [showWrongPin, setShowWrongPin] = useState<boolean>(false);
  const shakeAnimation = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();
  const inputRef = useRef<TextInput>(null);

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

  // Trigger shake when shouldShake prop changes to true
  useEffect(() => {
    if (shouldShake) {
      shake();
      setShowWrongPin(true);
      setPin(''); // Clear entered digits
      // Hide error message after 2 seconds
      setTimeout(() => {
        setShowWrongPin(false);
      }, 2000);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldShake]);

  const handleChangeText = (text: string) => {
    // Only allow numeric input, max 4 digits
    const sanitized = text.replace(/\D/g, '').slice(0, 4);
    setPin(sanitized);
    setShowWrongPin(false); // Clear error on new input
    
    // Auto-submit when PIN reaches 4 digits
    if (sanitized.length === 4) {
      onComplete(sanitized);
      setPin(''); // Clear after submission
    }
  };

  const handleSubmit = () => {
    if (pin.length === 4) {
      onComplete(pin);
      setPin(''); // Clear after submission
    }
  };

  // Auto-focus input on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  return (
    <KeyboardAvoidingView 
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.bottom : 0}
    >
      {/* Title and PIN display at top */}
      <View style={styles.topSection}>
        <Text style={styles.title}>{title}</Text>
        
        <Animated.View 
          style={[
            styles.pinDisplayContainer,
            { transform: [{ translateX: shakeAnimation }] }
          ]}
        >
          <View style={styles.pinDisplay}>
            {[0, 1, 2, 3].map((index) => (
              <View
                key={index}
                style={[
                  styles.pinDot,
                  index < pin.length && styles.pinDotFilled,
                ]}
              />
            ))}
          </View>
          {showWrongPin && (
            <Text style={styles.errorText}>WRONG PIN</Text>
          )}
        </Animated.View>
      </View>

      {/* Hidden TextInput for system keyboard */}
      <TextInput
        ref={inputRef}
        style={styles.hiddenInput}
        value={pin}
        onChangeText={handleChangeText}
        onSubmitEditing={handleSubmit}
        keyboardType="number-pad"
        returnKeyType="done"
        maxLength={4}
        autoFocus={true}
        secureTextEntry={false}
      />

      {/* Cancel button if provided */}
      {onCancel && (
        <TouchableOpacity
          style={styles.cancelButton}
          onPress={onCancel}
          activeOpacity={0.7}
        >
          <Text style={styles.cancelButtonText}>CANCEL</Text>
        </TouchableOpacity>
      )}
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#000000',
    flex: 1,
    justifyContent: 'center',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 30,
  },
  pinDisplayContainer: {
    alignItems: 'center',
    marginBottom: 40,
  },
  pinDisplay: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 15,
  },
  pinDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#FF00FF',
    backgroundColor: 'transparent',
  },
  pinDotFilled: {
    backgroundColor: '#FF00FF',
  },
  topSection: {
    alignItems: 'center',
    marginTop: 40,
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    width: 0,
    height: 0,
  },
  cancelButton: {
    marginTop: 40,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderWidth: 2,
    borderColor: '#C0C0C0',
    backgroundColor: '#C0C0C0',
  },
  cancelButtonText: {
    color: '#000000',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  errorText: {
    color: '#FF00FF',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 12,
    textAlign: 'center',
  },
});


