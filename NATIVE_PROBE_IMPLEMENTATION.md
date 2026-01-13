# Native Block State Probe Implementation - Complete

## Summary
Added instrumentation-only probe to AccessibilityService and created React Native native module for Block State Probe UI.

**NO enforcement behavior changed. NO architecture changes. Only instrumentation added.**

---

## Files Created/Modified

### 1. `GameGuardAccessibilityService.kt` (CREATED/MODIFIED)
**Location**: `android/app/src/main/java/com/sterling/mirrormate/dev/GameGuardAccessibilityService.kt`

**Changes (Instrumentation Only)**:
- ✅ Added singleton reference: `companion object { @Volatile var instance }`
- ✅ Set instance in `onServiceConnected()`, clear in `onDestroy()`
- ✅ Added probe state fields:
  - `@Volatile var lastEventPackage: String? = null`
  - `@Volatile var lastEventType: Int? = null`
- ✅ Added instrumentation in `onAccessibilityEvent()`:
  - `lastEventPackage = event.packageName?.toString()`
  - `lastEventType = event.eventType`
- ✅ Added probe getter methods (read-only access to same Set used in enforcement):
  - `getBlockedPackages(): Set<String>`
  - `getBlockedPackagesSize(): Int`
  - `getBlockedPackagesSample(count: Int): List<String>`
  - `isPackageBlocked(packageName: String): Boolean`

**Key Points**:
- Reads from the same `blockedPackages` HashSet used in `onAccessibilityEvent()`
- No new Set created - probe uses existing enforcement Set
- Thread-safe access (service runs on main thread)

---

### 2. `BlockStateProbeModule.kt` (NEW)
**Location**: `android/app/src/main/java/com/sterling/mirrormate/dev/BlockStateProbeModule.kt`

**Purpose**: React Native native module that exposes `getBlockStateProbe()` method

**Method**: `@ReactMethod fun getBlockStateProbe(promise: Promise)`

**Returns WritableMap with keys**:
- `serviceAlive` (Boolean) - true if service singleton is non-null
- `blockedSetSize` (Int) - size of blockedPackages HashSet
- `blockedSetSample` (Array<String>) - first 5 packages from set
- `lastEventPackage` (String or null) - last package name seen in event
- `lastEventType` (Int) - last event type (-1 if null)
- `isInstagramBlocked` (Boolean) - `blockedPackages.contains("com.instagram.android")`

**Null Handling**: If service is null, returns map with:
- `serviceAlive=false`
- `blockedSetSize=-1`
- `blockedSetSample=[]`
- `lastEventPackage=null`
- `lastEventType=-1`
- `isInstagramBlocked=false`

---

### 3. `BlockStateProbePackage.kt` (NEW)
**Location**: `android/app/src/main/java/com/sterling/mirrormate/dev/BlockStateProbePackage.kt`

**Purpose**: React Native package registration for BlockStateProbeModule

---

### 4. `MainApplication.kt` (CREATED/MODIFIED)
**Location**: `android/app/src/main/java/com/sterling/mirrormate/dev/MainApplication.kt`

**Changes**: Added `BlockStateProbePackage()` to packages list in `getPackages()`

**Note**: If MainApplication already exists, add this line to existing `getPackages()`:
```kotlin
packages.add(BlockStateProbePackage())
```

---

### 5. `packageScanner.ts` (MODIFIED)
**Location**: `services/packageScanner.ts`

**Changes**: Updated `getBlockStateProbe()` to call `NativeModules.BlockStateProbe.getBlockStateProbe()` and map response to TypeScript interface

**JS Call**: `NativeModules.BlockStateProbe.getBlockStateProbe()`

---

## Registration Notes

### React Native Module Registration
The `BlockStateProbePackage` must be registered in `MainApplication.getPackages()`.

If using Expo with custom native code, ensure:
1. `BlockStateProbePackage` is added to packages list
2. Module is accessible as `NativeModules.BlockStateProbe` in JS

### Gradle/Build Notes
No special Gradle configuration required. Standard React Native native module setup.

---

## Testing Checklist

After full rebuild + uninstall/reinstall on JOIN device:

1. **Enable Accessibility Service**
   - [ ] Service starts and logs `NATIVE_SERVICE_CONNECTED`
   - [ ] Service singleton is set

2. **Open Probe UI** (already exists in JoinReceiver paired screen)
   - [ ] Probe UI displays
   - [ ] `serviceAlive` shows `true` when service connected
   - [ ] `blockedSetSize` displays current set size
   - [ ] `blockedSetSample` shows first 5 packages
   - [ ] `lastEventPackage` updates when apps are opened
   - [ ] `lastEventType` shows event type

3. **Toggle IG Blocked on Host**
   - [ ] Host toggles Instagram blocked
   - [ ] Join device receives Supabase realtime update
   - [ ] `setGuardedPackages()` is called
   - [ ] Probe shows updated `blockedSetSize`
   - [ ] Probe shows `isInstagramBlocked=true` when blocked

4. **Launch IG on Join**
   - [ ] Open Instagram app
   - [ ] `lastEventPackage` shows `com.instagram.android`
   - [ ] `isInstagramBlocked` matches actual block state
   - [ ] Enforcement blocks app (if blocked)
   - [ ] Probe and enforcement use same Set (verified by matching `blockedSetSize`)

---

## Verification

**Same Data Path**: Probe reads from `GameGuardAccessibilityService.getInstance().blockedPackages` - the exact same HashSet used in `onAccessibilityEvent()` enforcement check.

**No Enforcement Changes**: Enforcement behavior is unchanged. Only instrumentation added.

---

## File Paths Summary

```
android/app/src/main/java/com/sterling/mirrormate/dev/
├── GameGuardAccessibilityService.kt (CREATED/MODIFIED)
├── BlockStateProbeModule.kt (NEW)
├── BlockStateProbePackage.kt (NEW)
└── MainApplication.kt (CREATED/MODIFIED)

services/
└── packageScanner.ts (MODIFIED)
```

---

## Next Steps

1. Full rebuild: `npx expo run:android` or `./gradlew clean && ./gradlew assembleDebug`
2. Uninstall old app from JOIN device
3. Install new build
4. Enable Accessibility Service
5. Pair devices (Host ↔ Join)
6. Open Probe UI on Join device
7. Test toggle + launch flow
