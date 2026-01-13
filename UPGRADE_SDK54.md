# Game Guard™ - Upgrade to Expo SDK 54

## Quick Upgrade

Run the automated upgrade script:
```bash
./upgrade-to-sdk54.sh
```

## Manual Upgrade Steps

### Step 1: Clean Caches
```bash
# Remove node_modules and caches
rm -rf node_modules
rm -rf .expo
rm -rf android/.gradle
rm -rf android/app/build
rm -rf android/build
rm -f package-lock.json
```

### Step 2: Update package.json
The `package.json` has been updated with SDK 54 compatible versions:
- `expo`: `~54.0.0`
- `react-native`: `0.74.5`
- All expo packages updated to SDK 54 compatible versions

### Step 3: Install Dependencies
```bash
# Install all dependencies
npm install

# Use expo install to ensure compatibility
npx expo install --fix
```

### Step 4: Update Individual Packages
```bash
# Core Expo packages
npx expo install expo@~54.0.0
npx expo install react-native@0.74.5

# Expo modules
npx expo install @react-native-async-storage/async-storage@2.1.0
npx expo install expo-crypto@~14.0.0
npx expo install expo-dev-client@~6.0.0
npx expo install expo-device@~7.0.0
npx expo install expo-application@~7.0.0
npx expo install expo-font@~14.0.0
npx expo install expo-build-properties@~0.12.0
```

### Step 5: Clear Expo Cache
```bash
npx expo start --clear
```

## Package Version Changes

### Updated Dependencies
- `expo`: `~52.0.0` → `~54.0.0`
- `react-native`: `0.76.0` → `0.74.5`
- `@react-native-async-storage/async-storage`: `1.23.1` → `2.1.0`
- `expo-crypto`: `~13.0.0` → `~14.0.0`
- `expo-dev-client`: `~5.0.0` → `~6.0.0`
- `expo-application`: `~6.0.0` → `~7.0.0`
- `expo-font`: `~13.0.0` → `~14.0.0`
- `expo-build-properties`: `~0.13.0` → `~0.12.0`

### Unchanged
- `react`: `18.3.1` (compatible with SDK 54)
- `@supabase/supabase-js`: `^2.45.0` (no change needed)
- `@expo-google-fonts/press-start-2p`: `^0.2.3` (no change needed)
- `lucide-react-native`: `^0.454.0` (no change needed)

## Verification

After upgrade, verify:
1. Run `npx expo start`
2. Check for "Project is incompatible" message - should be gone
3. Scan QR code with Expo Go app (SDK 54)
4. App should load without errors

## Troubleshooting

### "Project is incompatible" still shows
```bash
# Clear all caches
rm -rf node_modules .expo
npm install
npx expo start --clear
```

### Package version conflicts
```bash
# Let Expo resolve conflicts
npx expo install --fix
```

### Build errors
```bash
# Clean Android build
cd android
./gradlew clean
cd ..
npx expo prebuild --platform android --clean
```

### TypeScript errors
```bash
# Reinstall TypeScript types
npm install --save-dev @types/react @types/react-native
```

## Rollback

If upgrade causes issues:
```bash
# Restore backup
cp package.json.backup package.json
npm install
```

## Notes

- SDK 54 uses React Native 0.74.5 (downgrade from 0.76.0)
- Some expo packages have major version bumps
- `expo-build-properties` version decreased (SDK 54 uses 0.12.x)
- All changes are backward compatible with existing code




