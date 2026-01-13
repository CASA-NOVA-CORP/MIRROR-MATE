import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';

const DEVICE_ID_KEY = '@mirror_mate:device_id';

/**
 * Generate a UUID-like string without external dependencies.
 * Exported for pairing session UUID generation.
 */
export function generateUUID(): string {
  // Generate a UUID v4-like string
  const chars = '0123456789abcdef';
  const segments = [8, 4, 4, 4, 12];
  let uuid = '';
  
  for (let i = 0; i < segments.length; i++) {
    if (i > 0) uuid += '-';
    for (let j = 0; j < segments[i]; j++) {
      uuid += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  
  // Set version (4) and variant bits
  uuid = uuid.substring(0, 14) + '4' + uuid.substring(15, 19) + 
         ['8', '9', 'a', 'b'][Math.floor(Math.random() * 4)] + uuid.substring(20);
  
  return uuid;
}

/**
 * Get or create a stable device ID.
 * If device_id exists in AsyncStorage, reuse it.
 * Else generate a UUID, store to AsyncStorage, reuse forever.
 */
export async function getOrCreateDeviceId(): Promise<string> {
  try {
    // Check if device ID already exists
    const existingId = await AsyncStorage.getItem(DEVICE_ID_KEY);
    if (existingId) {
      console.log('[DeviceService] Reusing existing device ID:', existingId);
      return existingId;
    }

    // Generate new UUID-like ID
    const newDeviceId = generateUUID();
    console.log('[DeviceService] Generated new device ID:', newDeviceId);
    
    // Store to AsyncStorage
    await AsyncStorage.setItem(DEVICE_ID_KEY, newDeviceId);
    console.log('[DeviceService] Stored device ID to AsyncStorage');
    
    return newDeviceId;
  } catch (error: any) {
    console.error('[DeviceService] Error getting/creating device ID:', error);
    // Fallback: generate a temporary ID (not persisted, but won't crash)
    const fallbackId = `DEVICE_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    console.warn('[DeviceService] Using fallback device ID:', fallbackId);
    return fallbackId;
  }
}

/**
 * Get device name.
 * Uses existing device model/name if available; else fallback like "Android Device".
 */
export async function getDeviceName(): Promise<string> {
  try {
    if (Device.isDevice) {
      const deviceName = Device.deviceName || Device.modelName || null;
      if (deviceName) {
        console.log('[DeviceService] Using device name:', deviceName);
        return deviceName;
      }
    }

    // Fallback based on platform
    const fallbackName = Platform.OS === 'ios' 
      ? 'iOS Device' 
      : Platform.OS === 'android'
      ? 'Android Device'
      : 'Unknown Device';
    
    console.log('[DeviceService] Using fallback device name:', fallbackName);
    return fallbackName;
  } catch (error: any) {
    console.error('[DeviceService] Error getting device name:', error);
    return Platform.OS === 'android' ? 'Android Device' : 'iOS Device';
  }
}

