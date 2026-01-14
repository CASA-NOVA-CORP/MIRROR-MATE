// services/pinService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { supabase } from './supabase';

/**
 * PinService = Single Source of Truth for PIN + Pairing State
 * K.I.S.S. rules:
 * - Host sets universal 4-digit PIN once.
 * - Store salted hash in SecureStore (offline verification).
 * - Persist role / pairing metadata in AsyncStorage.
 * - Clean, canonical API with no duplicate methods.
 */

// --------------------
// Storage Keys (CANONICAL)
// --------------------
const HOST_PIN_HASH_KEY = 'host_pin_hash';
const HOST_PIN_SALT_KEY = 'host_pin_salt';
const HOST_PIN_SET_KEY = '@mirror_mate:host_pin_set';
const ROLE_KEY = '@mirror_mate:role';
const DEVICE_LINK_ID_KEY = '@mirror_mate:device_link_id';
const PAIRING_ID_KEY = '@mirror_mate:pairing_id';
const JOIN_ID_KEY = '@mirror_mate:join_id';
const PAIRING_CODE_KEY = '@mirror_mate:pairing_code';
const LAST_PAIR_ATTEMPT_KEY = '@mirror_mate:last_pair_attempt';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export class PinService {
  // ============================================================
  // PIN FLOW (CANONICAL)
  // ============================================================

  /**
   * Check if PIN has been set (reads flag from AsyncStorage)
   */
  static async isPinSet(): Promise<boolean> {
    const v = await AsyncStorage.getItem(HOST_PIN_SET_KEY);
    return v === 'true';
  }

  /**
   * Alias for isPinSet() - K.I.S.S. API consistency
   */
  static async hasPin(): Promise<boolean> {
    return this.isPinSet();
  }

  /**
   * Set PIN: validates 4 digits, generates salt, stores hash+salt in SecureStore, sets host_pin_set flag
   */
  static async setPin(pin4: string): Promise<void> {
    if (!/^\d{4}$/.test(pin4)) {
      throw new Error('PIN must be exactly 4 digits');
    }

    const saltBytes = await Crypto.getRandomBytesAsync(32);
    const saltHex = bytesToHex(saltBytes);

    const hash = await Crypto.digestStringAsync(
      Crypto.CryptoDigestAlgorithm.SHA256,
      pin4 + saltHex
    );

    await SecureStore.setItemAsync(HOST_PIN_HASH_KEY, hash);
    await SecureStore.setItemAsync(HOST_PIN_SALT_KEY, saltHex);
    await AsyncStorage.setItem(HOST_PIN_SET_KEY, 'true');
  }

  /**
   * Verify PIN: validates 4 digits, hashes with stored salt, compares, returns boolean
   * Works offline (local hash compare only)
   */
  static async verifyPin(pin4: string): Promise<boolean> {
    if (!/^\d{4}$/.test(pin4)) return false;

    try {
      const storedHash = await SecureStore.getItemAsync(HOST_PIN_HASH_KEY);
      const saltHex = await SecureStore.getItemAsync(HOST_PIN_SALT_KEY);
      if (!storedHash || !saltHex) return false;

      const inputHash = await Crypto.digestStringAsync(
        Crypto.CryptoDigestAlgorithm.SHA256,
        pin4 + saltHex
      );

      return inputHash === storedHash;
    } catch {
      return false;
    }
  }

  // ============================================================
  // OPTIONAL SYNC (NON-BLOCKING)
  // ============================================================

  /**
   * Get PIN hash from SecureStore (for syncing to DB)
   */
  static async getPinHash(): Promise<string | null> {
    try {
      return await SecureStore.getItemAsync(HOST_PIN_HASH_KEY);
    } catch {
      return null;
    }
  }

  /**
   * Sync PIN hash to device_links.master_pin (OPTIONAL, non-blocking)
   * Updates device_links.master_pin = <saltHex>:<hash> (packed format), does not throw
   */
  static async syncPinHashToDeviceLink(deviceLinkId: string): Promise<void> {
    try {
      const hash = await SecureStore.getItemAsync(HOST_PIN_HASH_KEY);
      const saltHex = await SecureStore.getItemAsync(HOST_PIN_SALT_KEY);
      if (!hash || !saltHex) return;

      await supabase
        .from('device_links')
        .update({ master_pin: `${saltHex}:${hash}` })
        .eq('id', deviceLinkId);
    } catch (error) {
      // Non-critical, don't throw
      console.error('[PinService] syncPinHashToDeviceLink failed (non-critical):', error);
    }
  }

  /**
   * Sync PIN hash from DB to join device (OPTIONAL, non-blocking)
   * Reads device_links.master_pin (packed as <saltHex>:<hash>) for kid_id + status='paired', stores locally, returns boolean
   */
  static async syncPinHashFromDbToJoin(kidId: string): Promise<boolean> {
    try {
      const { data, error } = await supabase
        .from('device_links')
        .select('master_pin')
        .eq('kid_id', kidId)
        .eq('status', 'paired')
        .maybeSingle();

      if (error || !data?.master_pin) return false;

      const packed = data.master_pin;
      if (!packed || !packed.includes(':')) return false;

      const [saltHex, hash] = packed.split(':');
      if (!saltHex || !hash) return false;

      // Store DB-provided hash and salt locally so emergency verify works offline
      await SecureStore.setItemAsync(HOST_PIN_HASH_KEY, hash);
      await SecureStore.setItemAsync(HOST_PIN_SALT_KEY, saltHex);
      await AsyncStorage.setItem(HOST_PIN_SET_KEY, 'true');
      return true;
    } catch {
      return false;
    }
  }

  // ============================================================
  // ROLE MANAGEMENT
  // ============================================================

  /**
   * Get current role: 'HOST' | 'JOIN' | null
   */
  static async getRole(): Promise<'HOST' | 'JOIN' | null> {
    const v = await AsyncStorage.getItem(ROLE_KEY);
    if (v === 'HOST') return 'HOST';
    if (v === 'JOIN') return 'JOIN';
    return null;
  }

  /**
   * Set role: 'HOST' | 'JOIN'
   */
  static async setRole(role: 'HOST' | 'JOIN'): Promise<void> {
    await AsyncStorage.setItem(ROLE_KEY, role);
  }

  /**
   * Clear role
   */
  static async clearRole(): Promise<void> {
    await AsyncStorage.removeItem(ROLE_KEY);
  }

  // ============================================================
  // PAIRING STATE HELPERS
  // ============================================================

  static async getDeviceLinkId(): Promise<string | null> {
    return AsyncStorage.getItem(DEVICE_LINK_ID_KEY);
  }

  static async setDeviceLinkId(id: string): Promise<void> {
    await AsyncStorage.setItem(DEVICE_LINK_ID_KEY, id);
  }

  static async getPairingId(): Promise<string | null> {
    return AsyncStorage.getItem(PAIRING_ID_KEY);
  }

  static async setPairingId(id: string): Promise<void> {
    await AsyncStorage.setItem(PAIRING_ID_KEY, id);
  }

  static async getPairingCode(): Promise<string | null> {
    return AsyncStorage.getItem(PAIRING_CODE_KEY);
  }

  static async setPairingCode(code: string): Promise<void> {
    await AsyncStorage.setItem(PAIRING_CODE_KEY, code);
  }

  static async getJoinId(): Promise<string | null> {
    return AsyncStorage.getItem(JOIN_ID_KEY);
  }

  static async setJoinId(id: string): Promise<void> {
    await AsyncStorage.setItem(JOIN_ID_KEY, id);
  }

  static async getLastPairAttemptAt(): Promise<number | null> {
    const v = await AsyncStorage.getItem(LAST_PAIR_ATTEMPT_KEY);
    if (!v) return null;
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : null;
  }

  static async setLastPairAttemptAt(ms: number): Promise<void> {
    await AsyncStorage.setItem(LAST_PAIR_ATTEMPT_KEY, String(ms));
  }

  /**
   * Clear pairing state (LOCAL ONLY)
   * Clears: role, pairingId, pairingCode, lastPairAttempt, joinId, deviceLinkId
   * DOES NOT clear PIN
   * DOES NOT touch Supabase
   */
  static async clearPairingStateLocalOnly(): Promise<void> {
    await AsyncStorage.multiRemove([
      ROLE_KEY,
      PAIRING_ID_KEY,
      PAIRING_CODE_KEY,
      LAST_PAIR_ATTEMPT_KEY,
      JOIN_ID_KEY,
      DEVICE_LINK_ID_KEY,
    ]);
  }

  // ============================================================
  // CONVENIENCE COMPATIBILITY (for App.tsx)
  // ============================================================

  /**
   * Clear PIN: deletes SecureStore hash+salt + clears host_pin_set flag
   */
  static async clearPin(): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(HOST_PIN_HASH_KEY);
      await SecureStore.deleteItemAsync(HOST_PIN_SALT_KEY);
      await AsyncStorage.removeItem(HOST_PIN_SET_KEY);
    } catch (error) {
      // Non-critical, don't throw
      console.error('[PinService] clearPin failed (non-critical):', error);
    }
  }

  // ============================================================
  // LEGACY COMPATIBILITY (for existing code that still calls these)
  // ============================================================

  /**
   * Legacy: getIsHost() -> getRole() === 'HOST'
   */
  static async getIsHost(): Promise<boolean | null> {
    const role = await this.getRole();
    if (role === 'HOST') return true;
    if (role === 'JOIN') return false;
    return null;
  }

  /**
   * Legacy: storeIsHost(boolean) -> setRole('HOST' | 'JOIN')
   */
  static async storeIsHost(isHost: boolean): Promise<void> {
    await this.setRole(isHost ? 'HOST' : 'JOIN');
  }

  /**
   * Legacy: getKidId() -> getJoinId() (for joiner devices)
   * Note: This is a compatibility method - prefer getJoinId() in new code
   */
  static async getKidId(): Promise<string | null> {
    return this.getJoinId();
  }

  /**
   * Legacy: storeKidId() -> setJoinId()
   * Note: This is a compatibility method - prefer setJoinId() in new code
   */
  static async storeKidId(kidId: string): Promise<void> {
    await this.setJoinId(kidId);
  }

  /**
   * Legacy: getLinkedParentId() / storeLinkedParentId()
   * These are not part of the canonical API but may be used by pairingService
   * Keeping for backward compatibility
   */
  static async getLinkedParentId(): Promise<string | null> {
    return AsyncStorage.getItem('@mirror_mate:linked_parent_id');
  }

  static async storeLinkedParentId(parentId: string): Promise<void> {
    await AsyncStorage.setItem('@mirror_mate:linked_parent_id', parentId);
  }

  /**
   * Store Host ID (parent_id) for downstream screens
   * Alias for storeLinkedParentId for clarity
   */
  static async storeHostId(parentId: string): Promise<void> {
    await this.storeLinkedParentId(parentId);
  }

  static async getHostId(): Promise<string | null> {
    return this.getLinkedParentId();
  }

  /**
   * Legacy: getIntent() / storeIntent()
   * These are not part of the canonical API but may be used by some screens
   * Keeping for backward compatibility
   */
  static async getIntent(): Promise<string | null> {
    return AsyncStorage.getItem('@mirror_mate:intent');
  }

  static async storeIntent(intent: string): Promise<void> {
    await AsyncStorage.setItem('@mirror_mate:intent', intent);
  }

  /**
   * Legacy: syncPinFromSupabase() -> syncPinHashFromDbToJoin()
   * Note: This method tries to get kidId from deviceLinkId first
   * Handles packed format: <saltHex>:<hash>
   */
  static async syncPinFromSupabase(): Promise<boolean> {
    try {
      const deviceLinkId = await this.getDeviceLinkId();
      if (!deviceLinkId) return false;

      const { data, error } = await supabase
        .from('device_links')
        .select('kid_id, master_pin')
        .eq('id', deviceLinkId)
        .maybeSingle();

      if (error || !data?.master_pin || !data?.kid_id) return false;

      const packed = data.master_pin;
      if (!packed || !packed.includes(':')) return false;

      const [saltHex, hash] = packed.split(':');
      if (!saltHex || !hash) return false;

      // Store DB-provided hash and salt locally
      await SecureStore.setItemAsync(HOST_PIN_HASH_KEY, hash);
      await SecureStore.setItemAsync(HOST_PIN_SALT_KEY, saltHex);
      await AsyncStorage.setItem(HOST_PIN_SET_KEY, 'true');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Legacy: syncHostPinHashFromDb() -> syncPinHashFromDbToJoin()
   * Alias for backward compatibility
   */
  static async syncHostPinHashFromDb(kidId: string): Promise<boolean> {
    return this.syncPinHashFromDbToJoin(kidId);
  }

  /**
   * Legacy: getHostPinHash() -> getPinHash()
   * Alias for backward compatibility
   */
  static async getHostPinHash(): Promise<string | null> {
    return this.getPinHash();
  }

  /**
   * Legacy: clearPairingState() / clearPairingStatus() -> clearPairingStateLocalOnly()
   * Alias for backward compatibility
   */
  static async clearPairingState(): Promise<void> {
    return this.clearPairingStateLocalOnly();
  }

  static async clearPairingStatus(): Promise<void> {
    return this.clearPairingStateLocalOnly();
  }

  /**
   * Legacy: storeDeviceLinkId() -> setDeviceLinkId()
   * Alias for naming consistency with storeIsHost(), storePairingCode()
   */
  static async storeDeviceLinkId(id: string): Promise<void> {
    return this.setDeviceLinkId(id);
  }

  /**
   * Legacy: storePairingCode() -> setPairingCode()
   * Alias for naming consistency with storeIsHost(), storeDeviceLinkId()
   */
  static async storePairingCode(code: string): Promise<void> {
    return this.setPairingCode(code);
  }
}
