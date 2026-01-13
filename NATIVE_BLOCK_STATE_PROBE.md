# Native Block State Probe Implementation

## K.I.S.S. Mission: Join-only Block State Probe UI

### Overview
The Block State Probe is a Join-only debug UI that displays live enforcement state by reading directly from the native AccessibilityService instance. This ensures the probe and enforcement share the exact same data path.

---

## Native Android Implementation Requirements

### 1. Add `getBlockStateProbe()` Method to PackageScannerModule

**Location**: `android/app/src/main/java/com/sterling/mirrormate/dev/PackageScannerModule.kt`

```kotlin
@ReactMethod
fun getBlockStateProbe(promise: Promise) {
    try {
        // Get the AccessibilityService instance
        val service = GameGuardAccessibilityService.getInstance()
        
        if (service == null) {
            // Service not connected
            val result = WritableMap()
            result.putBoolean("serviceConnected", false)
            result.putInt("blockedSetSize", 0)
            result.putArray("blockedSetSample", Arguments.createArray())
            result.putNull("lastEventPackageName")
            result.putBoolean("instagramBlocked", false)
            promise.resolve(result)
            return
        }
        
        // Read directly from service instance (same path as enforcement)
        val serviceConnected = service.isServiceConnected()
        val blockedSetSize = service.getBlockedPackagesSize()
        val blockedSetSample = service.getBlockedPackagesSample(5) // First 5 packages
        val lastEventPackageName = service.getLastEventPackageName()
        val instagramBlocked = service.isPackageBlocked("com.instagram.android")
        
        // Build result map
        val result = WritableMap()
        result.putBoolean("serviceConnected", serviceConnected)
        result.putInt("blockedSetSize", blockedSetSize)
        
        val sampleArray = Arguments.createArray()
        blockedSetSample.forEach { pkg ->
            sampleArray.pushString(pkg)
        }
        result.putArray("blockedSetSample", sampleArray)
        
        if (lastEventPackageName != null) {
            result.putString("lastEventPackageName", lastEventPackageName)
        } else {
            result.putNull("lastEventPackageName")
        }
        
        result.putBoolean("instagramBlocked", instagramBlocked)
        
        promise.resolve(result)
    } catch (e: Exception) {
        promise.reject("PROBE_ERROR", e.message, e)
    }
}
```

### 2. Add Helper Methods to GameGuardAccessibilityService

**Location**: `android/app/src/main/java/com/sterling/mirrormate/dev/GameGuardAccessibilityService.kt`

```kotlin
class GameGuardAccessibilityService : AccessibilityService() {
    // Existing blockedPackages HashSet
    private val blockedPackages = HashSet<String>()
    
    // Track last event package name for probe
    @Volatile
    private var lastEventPackageName: String? = null
    
    companion object {
        @Volatile
        private var instance: GameGuardAccessibilityService? = null
        
        fun getInstance(): GameGuardAccessibilityService? {
            return instance
        }
    }
    
    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        // ... existing code ...
    }
    
    override fun onDestroy() {
        super.onDestroy()
        instance = null
    }
    
    override fun onAccessibilityEvent(event: AccessibilityEvent) {
        if (event.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            val packageName = event.packageName?.toString()
            
            // Track last event package name for probe
            if (packageName != null) {
                lastEventPackageName = packageName
            }
            
            // Existing enforcement check
            if (packageName != null && blockedPackages.contains(packageName)) {
                performGlobalAction(GLOBAL_ACTION_BACK)
                Log.d(TAG, "NATIVE_INTERCEPT_TRIGGERED pkg=$packageName")
            }
        }
    }
    
    // Probe helper methods
    fun isServiceConnected(): Boolean {
        return instance != null
    }
    
    fun getBlockedPackagesSize(): Int {
        return blockedPackages.size
    }
    
    fun getBlockedPackagesSample(count: Int): List<String> {
        return blockedPackages.take(count).toList()
    }
    
    fun getLastEventPackageName(): String? {
        return lastEventPackageName
    }
    
    fun isPackageBlocked(packageName: String): Boolean {
        // Use the exact same contains-check as enforcement
        return blockedPackages.contains(packageName)
    }
}
```

---

## Critical Requirements

1. ✅ **SAME DATA PATH**: The probe must read from the same `blockedPackages` HashSet used in `onAccessibilityEvent`
2. ✅ **SINGLETON ACCESS**: Use the companion object `getInstance()` to access the service instance
3. ✅ **SYNCHRONOUS CHECK**: `isPackageBlocked()` must use the exact same `contains()` check as enforcement
4. ✅ **LAST EVENT TRACKING**: Track `lastEventPackageName` in `onAccessibilityEvent` for probe display
5. ✅ **THREAD SAFETY**: All reads are from the main thread (AccessibilityService runs on main thread)

---

## Return Value Structure

The native method must return a `WritableMap` with the following keys:

```typescript
{
  serviceConnected: boolean;        // Is AccessibilityService connected?
  blockedSetSize: number;           // Size of blockedPackages HashSet
  blockedSetSample: string[];       // First 5 packages from the set
  lastEventPackageName: string | null; // Last package name seen in onAccessibilityEvent
  instagramBlocked: boolean;        // Result of blockedPackages.contains("com.instagram.android")
}
```

---

## Testing Checklist

- [ ] `getBlockStateProbe()` returns correct service connection status
- [ ] `blockedSetSize` matches the actual HashSet size
- [ ] `blockedSetSample` returns first 5 packages from the set
- [ ] `lastEventPackageName` updates when accessibility events occur
- [ ] `instagramBlocked` returns true when `com.instagram.android` is in the set
- [ ] Probe data matches enforcement behavior (same HashSet)
- [ ] No crashes when service is not connected
- [ ] Probe updates live when `setGuardedPackages()` is called

---

## Logging

Add debug logs to verify probe is working:

```kotlin
Log.d(TAG, "PROBE: serviceConnected=$serviceConnected blockedSetSize=$blockedSetSize instagramBlocked=$instagramBlocked")
```
