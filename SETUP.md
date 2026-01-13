# Game Guard™ - Quick Setup Guide

## Prerequisites

1. **Expo Development Build Required**
   ```bash
   npx expo install expo-dev-client
   ```

2. **Android Development Environment**
   - Android Studio
   - Android SDK (API 24+)
   - Java/Kotlin development tools

## Installation Steps

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Supabase

1. Create tables as specified in `SUPABASE_SCHEMA.md`
2. Enable Realtime on `device_links` and `kid_apps` tables
3. Verify Supabase URL and keys in `services/supabase.ts`

### 3. Build Native Android Code

```bash
# Generate native Android project
npx expo prebuild --platform android

# Build and run
npx expo run:android
```

### 4. Enable Accessibility Service

After first launch:
1. Go to Android Settings > Accessibility
2. Find "Game Guard™"
3. Enable the service
4. Return to app

## Project Structure

```
game-guardian/
├── android/                    # Native Android code
│   └── app/src/main/
│       ├── java/com/gameguardian/
│       │   ├── GameGuardAccessibilityService.kt
│       │   ├── PackageScannerModule.kt
│       │   ├── MainActivity.kt
│       │   └── MainApplication.kt
│       ├── res/
│       │   ├── xml/accessibility_service_config.xml
│       │   └── values/strings.xml
│       └── AndroidManifest.xml
├── components/                 # React components
│   ├── PinPad.tsx
│   ├── PairingScreen.tsx
│   └── MainScreen.tsx
├── services/                   # Business logic
│   ├── supabase.ts
│   ├── pinService.ts
│   ├── packageScanner.ts
│   ├── pairingService.ts
│   └── accessibilityService.ts
├── App.tsx                     # Main app entry
├── app.json                    # Expo configuration
└── package.json
```

## Key Features Implemented

✅ **Silent Block (The Ghost)**
- Android Accessibility Service
- Monitors `TYPE_WINDOW_STATE_CHANGED`
- Performs BACK/HOME actions silently

✅ **4-Digit Master PIN**
- Encrypted storage in Supabase
- Synced to AsyncStorage
- Required on cold start/background return
- Emergency override via long-press

✅ **Browser Lockdown**
- Auto-detection of browser packages
- Auto-blocked on package install
- Comprehensive browser list

✅ **Real-Time Mirror**
- Package scanning on boot
- Syncs to Supabase `kid_apps` table
- New apps default to is_blocked = true
- Real-time updates via subscriptions

✅ **Pairing System**
- 6-character alphanumeric code
- One-time handshake
- Supabase realtime linking

✅ **SEGA-Style Aesthetic**
- Black background (#000000)
- Neon pink accents (#FF00FF)
- White, bold, monospaced text
- Courier font
- No animations
- Minimal battery impact

## Development Notes

- Native modules require `expo-dev-client` (cannot use Expo Go)
- Mock package scanner available when native module unavailable
- All browser packages automatically detected and blocked
- Efficient package scanning (only new packages synced)

## Production Build

```bash
# Using EAS Build
eas build --platform android --profile production

# Or local build
cd android
./gradlew assembleRelease
```

## Troubleshooting

### Accessibility Service Not Working
- Verify service enabled in Android Settings
- Check `AndroidManifest.xml` service declaration
- Restart device

### Packages Not Syncing
- Verify Supabase connection
- Check `kid_apps` table exists
- Verify Realtime enabled on table

### PIN Verification Issues
- Ensure PIN synced from Supabase during pairing
- Check AsyncStorage permissions
- Re-pair device if needed

## Next Steps

1. Test pairing flow with Parent App
2. Verify package scanning works
3. Test Accessibility Service blocking
4. Verify PIN entry on cold start
5. Test emergency override (long-press)


