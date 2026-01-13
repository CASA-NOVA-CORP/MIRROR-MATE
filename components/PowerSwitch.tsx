import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';

interface PowerSwitchProps {
  value: boolean; // true = ON (blocked), false = OFF (unblocked)
  onValueChange: (value: boolean) => void;
}

export const PowerSwitch: React.FC<PowerSwitchProps> = ({ value, onValueChange }) => {
  return (
    <TouchableOpacity
      style={[
        styles.switch,
        value ? styles.switchOn : styles.switchOff
      ]}
      onPress={() => onValueChange(!value)}
      activeOpacity={0.8}
    >
      {value && (
        <Text style={styles.gameOverText}>GAME OVER</Text>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  switch: {
    width: 60,
    height: 30,
    borderRadius: 0, // Rectangular (no border radius)
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  switchOff: {
    borderColor: '#330033',
    backgroundColor: 'transparent',
  },
  switchOn: {
    borderColor: '#FF00FF',
    backgroundColor: '#FF00FF',
    // Glow effect using shadow
    shadowColor: '#FF00FF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 8,
    elevation: 8, // Android shadow
  },
  gameOverText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
});

