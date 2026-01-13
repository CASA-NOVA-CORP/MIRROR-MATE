# Native Android Accessibility Service Enforcement

## K.I.S.S. Architecture: Synchronous Native Enforcement

### Core Principle
**NEVER call JS/React Native bridge in the enforcement path.** The native AccessibilityService must maintain its own in-memory `HashSet<String>` for synchronous package blocking checks.

---

## Native Android Implementation Requirements

### 1. Data Structure
```kotlin
class GameGuardAccessibilityService : AccessibilityService() {
    // In-memory Set maintained by native code
    private val blockedPackages = HashSet<String>()
    
    // Thread-safe access (AccessibilityService runs on main thread)
    private fun isPackageBlocked(packageName: String): Boolean {
        return blockedPackages.contains(packageName)
    }
}
```

### 2. React Native Bridge Method
```kotlin
@ReactMethod
fun setGuardedPackages(packages: ReadableArray, promise: Promise) {
    try {
        // Clear existing set
        blockedPackages.clear()
        
        // Populate from JS array
        for (i in 0 until packages.size()) {
            val packageName = packages.getString(i)
            if (packageName != null) {
                blockedPackages.add(packageName)
            }
        }
        
        // Log Set update: size + sample (first 5)
        val sample = blockedPackages.take(5).joinToString(", ")
        Log.d(TAG, "NATIVE_SET_UPDATE size=${blockedPackages.size} sample=[$sample]")
        
        promise.resolve(null)
    } catch (e: Exception) {
        promise.reject("SET_GUARDED_PACKAGES_ERROR", e)
    }
}
```

### 3. Enforcement Path (onAccessibilityEvent)
```kotlin
override fun onAccessibilityEvent(event: AccessibilityEvent) {
    if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
        return
    }
    
    val packageName = event.packageName?.toString() ?: return
    
    // SYNCHRONOUS CHECK - no async, no Promise, no JS bridge
    val isBlocked = blockedPackages.contains(packageName)
    
    // Log enforcement check: packageName + isBlocked
    Log.d(TAG, "NATIVE_ENFORCEMENT_CHECK pkg=$packageName blocked=$isBlocked")
    
    if (isBlocked) {
        // Block immediately - perform GLOBAL_ACTION_BACK or GLOBAL_ACTION_HOME
        performGlobalAction(GLOBAL_ACTION_BACK)
        Log.d(TAG, "NATIVE_INTERCEPT_TRIGGERED pkg=$packageName")
    }
}
```

### 4. Service Lifecycle
```kotlin
override fun onServiceConnected() {
    super.onServiceConnected()
    // Service started - JS will call setGuardedPackages() to hydrate the Set
    // No need to fetch from JS here - wait for JS to push updates
}

override fun onInterrupt() {
    // Service interrupted - Set remains in memory
}
```

---

## JS → Native Sync Points

The JS side calls `setGuardedPackages()` at these points:

1. **Service Start/Resume**: `MainScreen.loadStatus()` → `AccessibilityService.syncGuardedPackages()`
2. **Supabase Realtime Update**: `MainScreen` listener → `AccessibilityService.updateBlockedPackage()` → `syncBlockedPackagesToNative()`
3. **Initial Cache Build**: `MainScreen.buildBlockedCache()` → `AccessibilityService.updateBlockedCache()` → `syncBlockedPackagesToNative()`
4. **Periodic Refresh**: `AccessibilityService.refreshBlockedPackages()` → `syncBlockedPackagesToNative()`

---

## Logging Requirements

### Set Update Log (when setGuardedPackages is called)
```
NATIVE_SET_UPDATE size=42 sample=[com.example.app1, com.example.app2, com.example.app3, com.example.app4, com.example.app5]
```

### Enforcement Check Log (in onAccessibilityEvent)
```
NATIVE_ENFORCEMENT_CHECK pkg=com.example.blockedapp blocked=true
NATIVE_INTERCEPT_TRIGGERED pkg=com.example.blockedapp
```

---

## Critical Rules

1. ✅ **DO**: Maintain `HashSet<String>` in native code
2. ✅ **DO**: Check `blockedPackages.contains(packageName)` synchronously
3. ✅ **DO**: Update Set via `setGuardedPackages()` from JS
4. ❌ **DON'T**: Call JS bridge methods in `onAccessibilityEvent`
5. ❌ **DON'T**: Use Promises/async in enforcement path
6. ❌ **DON'T**: Fetch from Supabase in native code

---

## Example Native Module Registration

```kotlin
class PackageScannerModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    override fun getName() = "PackageScanner"
    
    @ReactMethod
    fun setGuardedPackages(packages: ReadableArray, promise: Promise) {
        // Get service instance and update its Set
        val service = GameGuardAccessibilityService.getInstance()
        service?.updateBlockedPackages(packages)
        promise.resolve(null)
    }
    
    // ... other methods
}
```

---

## Testing Checklist

- [ ] Set is populated on service start
- [ ] Set is updated when JS calls `setGuardedPackages()`
- [ ] Enforcement check is synchronous (no delay)
- [ ] Logs appear for Set updates and enforcement checks
- [ ] Blocked apps are intercepted immediately
- [ ] No JS bridge calls in `onAccessibilityEvent`
