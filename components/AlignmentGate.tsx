import React, { useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { MirrorMateLogo } from './MirrorMateLogo';

export type IntentType = 'MY_CHILD' | 'MY_PARTNER' | 'TRUSTED_FRIEND';

interface AlignmentGateProps {
  onSelectRole: (isHost: boolean) => void;
  onResumeCheck?: () => Promise<boolean>; // Optional callback to check for existing paired session
}

export const AlignmentGate: React.FC<AlignmentGateProps> = ({ onSelectRole, onResumeCheck }) => {
  // HOST RESUME CHECK: Run resume check when Alignment Gate mounts
  useEffect(() => {
    if (onResumeCheck) {
      onResumeCheck().catch((error) => {
        console.error('[AlignmentGate] Resume check error (non-critical):', error);
      });
    }
  }, [onResumeCheck]);
  return (
    <View style={styles.container}>
      {/* LAYOUT INVERSION: Buttons at top (header) */}
      <View style={styles.buttonContainer}>
        <TouchableOpacity
          style={styles.button}
          onPress={() => onSelectRole(true)} // HOST (Generator)
          activeOpacity={0.7}
        >
          <Text style={styles.buttonText}>HOST (Generate Code)</Text>
        </TouchableOpacity>
        
        <TouchableOpacity
          style={styles.button}
          onPress={() => onSelectRole(false)} // JOIN (Receiver)
          activeOpacity={0.7}
        >
          <Text style={styles.buttonText}>JOIN (Enter Code)</Text>
        </TouchableOpacity>
      </View>
      
      {/* LAYOUT INVERSION: Logo at bottom (footer) */}
      <View style={styles.logoContainer}>
        <MirrorMateLogo />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 40,
  },
  buttonContainer: {
    width: '100%',
    maxWidth: 300,
    marginTop: 60,
    gap: 20,
  },
  logoContainer: {
    marginBottom: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    backgroundColor: '#000000',
    paddingVertical: 15,
    paddingHorizontal: 40,
    borderWidth: 2,
    borderColor: '#FF00FF',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 200,
    cursor: 'pointer', // For web/emulator
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
});

