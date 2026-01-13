# Master Sovereign Handshake Directive — V7.8 (Final)

## Mission

Eliminate the Host hang on "Establishing Mirror Connection" by enforcing a two-phase, database-echo handshake. All navigation must be gated on explicit Supabase confirmations. No optimistic routing. No timing assumptions.

## 0️⃣ Supabase Pre-Flight (REQUIRED — DO FIRST)

Before any code changes or testing:

1. **Set device_links → Replica Identity = FULL**
   - Dashboard → Database → Tables → device_links → Edit
   - Set Replica Identity to FULL

2. **Ensure device_links is included in supabase_realtime publication**
   - Dashboard → Database → Publications → supabase_realtime
   - Verify device_links table is enabled

3. **Temporarily disable RLS on device_links for this test pass**
   - (or explicitly allow UPDATE for Host + Join)
   - Goal: eliminate silent permission drops during handshake validation

## 1️⃣ Joiner — Signal, Sync, Exit (NO EARLY NAV)

On Pairing Code Submit (Join device):

### A) Write (must await)
```typescript
const { error } = await supabase
  .from('device_links')
  .update({ kid_id: JOIN_UUID, status: 'paired' })
  .eq('pairing_code', code);

if (error) {
  // show invalid code / error UI
  return;
}
console.log('HANDSHAKE: Joiner Detected');
```

### B) Scan (must await)
```typescript
await PackageScannerService.syncPackagesToSupabase(JOIN_UUID, true);
```

### C) Exit (only after A + B complete)
```typescript
BackHandler.exitApp(); // or route to JoinHome if not exiting
```

**🚫 Joiner must never navigate before write + scan complete.**

## 2️⃣ Host — Subscribe Early, Claim, Confirm (Two-Phase)

### A) Subscribe BEFORE showing pairing code
- Establish realtime subscription immediately after row insert
- Only then display the pairing code to the user

### B) Two-Phase Logic (single subscription, no duplication)

#### PHASE 1 — Detect & Claim (DO NOT NAVIGATE)
**Trigger when:**
- `payload.new.kid_id` exists
- AND `payload.new.parent_id === 'TEMP_HOST_ID'` (or null)

**Action:**
```typescript
console.log('HANDSHAKE: Joiner Detected — Claiming');
await supabase
  .from('device_links')
  .update({ parent_id: HOST_UUID })
  .eq('id', pairingId);
```
**🚫 No navigation here.**

#### PHASE 2 — Echo Confirm & Navigate
**Trigger only when:**
- `payload.new.kid_id` exists
- AND `payload.new.parent_id === HOST_UUID`

**Action:**
```typescript
console.log('HANDSHAKE: Claim Confirmed — Navigating');
channel.unsubscribe();
navigation.replace('CommandCenter');
```
**✅ Host navigates only after database reflects Host authority.**

## 3️⃣ Emergency Exit (Dev Safety Net)

Add a 30-second timeout on Host after subscription starts:

- If Phase 2 is not reached within 30s:
  - Stop spinner
  - Show "Pairing timed out — Retry"
  - Allow resubscribe or regenerate code

**Purpose:** prevent infinite hangs during rare network blips. This does not alter core handshake logic.

## 4️⃣ Cleanup & Hygiene

Ensure `channel.unsubscribe()` is called:
- After successful Phase 2 navigation
- In useEffect cleanup on unmount

**(Optional but recommended)**
TTL cleanup for zombie rows:
- `parent_id = TEMP_HOST_ID`
- `kid_id IS NULL`
- `created_at` older than X minutes

## 5️⃣ K.I.S.S. Logging (Minimal, Auditable)

Required logs only:
- `console.log('HANDSHAKE: Joiner Detected');`
- `console.log('HANDSHAKE: Claim Confirmed');`

No verbose spam. Logs are for truth-anchoring only.

## ✅ Success Criteria

- ✅ Join exits only after write + scan
- ✅ Host never hangs on "Establishing Mirror Connection"
- ✅ Navigation occurs only after Host claim echoes from DB
- ✅ No orphan TEMP_HOST_ID rows accumulate
- ✅ Pairing succeeds deterministically on real devices

## 🧭 Final Note

This is a distributed systems handshake, not a UI problem.

The database is the sole source of truth.

**Joiner:** "I'm here."  
**Host:** "I claim authority."  
**Database:** "Authority confirmed."  
**App:** "Proceed."

## Technical Notes

- Column name is `kid_id` (not `kid_device_id`) - matches existing schema
- Column name is `status` (not `is_active`) - uses 'active' | 'paired' | 'cancelled'
- Host must subscribe BEFORE displaying the pairing code
- Two-phase handshake ensures database echo before navigation
- 30-second timeout prevents infinite hangs
