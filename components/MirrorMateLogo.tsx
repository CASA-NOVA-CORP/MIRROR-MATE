import React from 'react';
import { View, Text, StyleSheet, Platform } from 'react-native';

interface MirrorMateLogoProps {
  size?: number;
}

export const MirrorMateLogo: React.FC<MirrorMateLogoProps> = ({ size = 200 }) => {
  const framePadding = 20;
  const frameWidth = size + framePadding * 2;
  const frameHeight = size * 1.2 + framePadding * 2;

  return (
    <View style={[styles.container, { width: frameWidth, height: frameHeight }]}>
      {/* Black background with thin neon-pink border */}
      <View style={[styles.frame, { width: frameWidth, height: frameHeight }]}>
        {/* MIRROR text */}
        <Text style={[styles.text, styles.mirrorText]}>MIRROR</Text>
        
        {/* Solid red heart */}
        <Text style={styles.heart}>♥</Text>
        
        {/* MATE text */}
        <Text style={[styles.text, styles.mateText]}>MATE</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000000',
  },
  frame: {
    backgroundColor: '#000000',
    borderWidth: 2,
    borderColor: '#FF00FF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  text: {
    color: '#FFFFFF',
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  mirrorText: {
    fontSize: 24,
    marginBottom: 10,
  },
  mateText: {
    fontSize: 24,
    marginTop: 10,
  },
  heart: {
    color: '#FF0000',
    fontSize: 40,
    fontWeight: 'bold',
  },
});




