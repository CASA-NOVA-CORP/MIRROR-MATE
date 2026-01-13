// services/pairingService.ts
import { supabase } from './supabase';
import { PinService } from './pinService';
import { generateUUID, getDeviceName } from './deviceService';

/**
 * PairingService = Handshake Orchestration
 * K.I.S.S. rules:
 * - Host generates 6-digit code, creates device_links record with status='active'
 * - Joiner enters code, updates device_links with kid_id and status='paired'
 * - All pairing state flows through device_links table (source of truth)
 * - MVP Mode: Uses TEMP_HOST_ID fallback when Supabase auth is not available
 */

// MVP Mode: Fallback parent_id when auth is not available
const TEMP_HOST_ID = 'TEMP_HOST_ID';

// Pairing code expiration: 5 minutes
const PAIRING_CODE_EXPIRY_MS = 5 * 60 * 1000;

/**
 * Generate a random 6-digit pairing code
 */
function generatePairingCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

/**
 * Get parent_id (host identifier)
 * Priority: auth.uid() > TEMP_HOST_ID (MVP mode)
 */
async function getParentId(): Promise<string> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id) {
      console.log('[PairingService] Using auth.uid() as parent_id:', user.id);
      return user.id;
    }
  } catch (error) {
    console.log('[PairingService] Auth check failed (non-critical):', error);
  }
  
  // MVP Mode: Fallback to TEMP_HOST_ID
  console.log('[PairingService] Using TEMP_HOST_ID fallback (MVP mode)');
  return TEMP_HOST_ID;
}

export class PairingService {
  /**
   * Create a pairing code (HOST flow)
   * - Validates user is Host using PinService.getIsHost()
   * - Generates 6-digit code
   * - Creates device_links record with status='active'
   * - Stores pairing_id and pairing_code in PinService
   * - Returns { success, code, pairingId, parentId, error }
   */
  static async createPairingCode(): Promise<{
    success: boolean;
    code?: string;
    pairingId?: string;
    parentId?: string;
    error?: string;
  }> {
    try {
      // ROLE VALIDATION: Ensure user is Host
      const isHost = await PinService.getIsHost();
      if (isHost !== true) {
        console.error('[PairingService] createPairingCode called but user is not Host');
        return {
          success: false,
          error: 'ROLE_NOT_HOST',
        };
      }

      // Get parent_id (auth.uid() or TEMP_HOST_ID)
      const parentId = await getParentId();
      
      // Generate 6-digit code
      const code = generatePairingCode();
      console.log('[PairingService] Generated pairing code:', code);

      // Calculate expiration time (5 minutes from now)
      const expiresAt = new Date(Date.now() + PAIRING_CODE_EXPIRY_MS).toISOString();

      // Create device_links record
      const { data, error } = await supabase
        .from('device_links')
        .insert({
          pairing_code: code,
          parent_id: parentId,
          status: 'active',
          expires_at: expiresAt,
        })
        .select('id')
        .single();

      if (error || !data) {
        console.error('[PairingService] Failed to create device_links record:', error);
        
        // AUTH TRUTH: Check if error is due to missing auth
        if (error?.code === 'PGRST301' || error?.message?.includes('auth')) {
          return {
            success: false,
            error: 'AUTH_REQUIRED',
          };
        }
        
        return {
          success: false,
          error: error?.message || 'Failed to create pairing code',
        };
      }

      const pairingId = data.id;
      console.log('[PairingService] Created device_links record:', pairingId);

      // Store pairing state in PinService
      await PinService.setPairingId(pairingId);
      await PinService.storePairingCode(code);
      await PinService.setLastPairAttemptAt(Date.now());
      await PinService.storeHostId(parentId);

      return {
        success: true,
        code,
        pairingId,
        parentId,
      };
    } catch (error: any) {
      console.error('[PairingService] Exception in createPairingCode:', error);
      return {
        success: false,
        error: error?.message || 'Failed to create pairing code',
      };
    }
  }

  /**
   * Enter pairing code (JOINER flow)
   * - Finds device_links record with matching pairing_code and status='active'
   * - Validates code is not expired
   * - Updates device_links with kid_id and status='paired'
   * - Stores device_link_id, kid_id, and parent_id in PinService
   * - Returns { success, kidId, parentId, error }
   */
  static async enterPairingCode(code: string): Promise<{
    success: boolean;
    kidId?: string;
    parentId?: string;
    error?: string;
  }> {
    try {
      // Validate code format
      const sanitizedCode = code.replace(/\D/g, '');
      if (sanitizedCode.length !== 6) {
        return {
          success: false,
          error: 'Code must be 6 digits',
        };
      }

      console.log('[PairingService] Looking up pairing code:', sanitizedCode);

      // Find device_links record with matching code and status='active'
      // GUARDED PAIRING: Include kid_id in select to check if already paired
      const { data, error } = await supabase
        .from('device_links')
        .select('id, parent_id, status, expires_at, kid_id')
        .eq('pairing_code', sanitizedCode)
        .eq('status', 'active')
        .maybeSingle();

      if (error) {
        console.error('[PairingService] Error looking up pairing code:', error);
        return {
          success: false,
          error: error.message || 'Failed to lookup pairing code',
        };
      }

      if (!data) {
        console.log('[PairingService] Pairing code not found or expired:', sanitizedCode);
        return {
          success: false,
          error: 'CODE_NOT_FOUND_OR_EXPIRED',
        };
      }

      // Check if code is expired
      const expiresAt = new Date(data.expires_at);
      if (expiresAt.getTime() < Date.now()) {
        console.log('[PairingService] Pairing code expired:', sanitizedCode);
        // Update status to 'expired' (non-critical, ignore errors)
        const { error: updateError } = await supabase
          .from('device_links')
          .update({ status: 'expired' })
          .eq('id', data.id);
        if (updateError) {
          console.log('[PairingService] Failed to update expired status (non-critical):', updateError);
        }
        
        return {
          success: false,
          error: 'CODE_NOT_FOUND_OR_EXPIRED',
        };
      }

      // GUARDED PAIRING: Only update if kid_id is null or status is 'pending'/'active'
      // Do NOT use blanket upsert - only update when safe to do so
      if (data.kid_id) {
        // If kid_id exists, this code was already used (even if status isn't 'paired' yet)
        console.log('[PairingService] GUARDED PAIRING: Row already has kid_id - rejecting duplicate join attempt');
        return {
          success: false,
          error: 'CODE_ALREADY_USED',
        };
      }

      // GUARDED PAIRING: Verify status is 'active' or 'pending' before proceeding
      // (We already filtered for 'active' in the query, but this is defensive)
      if (data.status !== 'active' && data.status !== 'pending') {
        console.log('[PairingService] GUARDED PAIRING: Row status is not active/pending - rejecting join attempt');
        return {
          success: false,
          error: 'CODE_NOT_AVAILABLE',
        };
      }

      // DIRECTIVE 9: Generate fresh UUID per pairing session (not persistent device ID)
      const kidId = generateUUID(); // Fresh UUID per pairing session
      const deviceName = await getDeviceName();
      console.log('[PairingService] DIRECTIVE 9: Using fresh pairing-session kid_id:', kidId, 'device_name:', deviceName);

      // TRUTH-ANCHORED: Update ONLY this specific row (kid_id is guaranteed null from check above)
      // No blanket upsert - direct update to the row we queried
      // AWAIT WRITE ACKNOWLEDGMENT: Must await the mutation Promise (no optimistic updates)
      const { error: updateError } = await supabase
        .from('device_links')
        .update({
          kid_id: kidId,
          device_name: deviceName,
          status: 'paired',
        })
        .eq('id', data.id)
        .eq('status', 'active'); // Extra safety: only update if still 'active'

      if (updateError) {
        console.error('[PairingService] Failed to update device_links:', updateError);
        return {
          success: false,
          error: updateError.message || 'Failed to complete pairing',
        };
      }

      // TRUTH-ANCHORED: Verify write acknowledgment by reading back the row
      // This ensures the write was persisted before returning success
      const { data: verifyData, error: verifyError } = await supabase
        .from('device_links')
        .select('kid_id, status, parent_id')
        .eq('id', data.id)
        .single();

      if (verifyError || !verifyData) {
        console.error('[PairingService] Failed to verify write acknowledgment:', verifyError);
        return {
          success: false,
          error: 'Failed to verify pairing completion',
        };
      }

      // TRUTH-ANCHORED: Only return success if kid_id is actually set in the database
      if (!verifyData.kid_id || verifyData.status !== 'paired') {
        console.error('[PairingService] Write verification failed: kid_id not set or status not paired', verifyData);
        return {
          success: false,
          error: 'Pairing write not acknowledged',
        };
      }

      console.log('[PairingService] Pairing complete and verified! device_link_id:', data.id, 'kid_id:', kidId, 'parent_id:', verifyData.parent_id);

      // Store pairing state in PinService
      await PinService.storeDeviceLinkId(data.id);
      await PinService.setJoinId(kidId);
      await PinService.storeIsHost(false);
      if (data.parent_id) {
        await PinService.storeHostId(data.parent_id);
      }

      return {
        success: true,
        kidId,
        parentId: verifyData.parent_id || data.parent_id || null,
      };
    } catch (error: any) {
      console.error('[PairingService] Exception in enterPairingCode:', error);
      return {
        success: false,
        error: error?.message || 'Failed to enter pairing code',
      };
    }
  }

  /**
   * Reset local pairing state (clears AsyncStorage pairing keys)
   * Does NOT touch Supabase (device_links records remain)
   * Does NOT clear PIN
   */
  static async resetLocalPairingState(): Promise<void> {
    console.log('[PairingService] Resetting local pairing state');
    await PinService.clearPairingState();
  }

  /**
   * PAIRING ZOMBIE CLEANUP: Remove orphaned pairing attempts
   * Deletes rows where:
   * - parent_id = TEMP_HOST_ID
   * - kid_id IS NULL
   * - created_at older than X minutes
   * This prevents test pollution and duplicate key conflicts
   */
  static async cleanupZombiePairings(ttlMinutes: number = 10): Promise<number> {
    try {
      const ttlMs = ttlMinutes * 60 * 1000;
      const cutoffTime = new Date(Date.now() - ttlMs).toISOString();

      const { data, error } = await supabase
        .from('device_links')
        .delete()
        .eq('parent_id', TEMP_HOST_ID)
        .is('kid_id', null)
        .lt('created_at', cutoffTime)
        .select('id');

      if (error) {
        console.error('[PairingService] Failed to cleanup zombie pairings:', error);
        return 0;
      }

      const deletedCount = data?.length || 0;
      if (deletedCount > 0) {
        console.log(`[PairingService] Cleaned up ${deletedCount} zombie pairing(s) older than ${ttlMinutes} minutes`);
      }

      return deletedCount;
    } catch (error: any) {
      console.error('[PairingService] Exception in cleanupZombiePairings:', error);
      return 0;
    }
  }
}
