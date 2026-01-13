# Game Guard™ - Android Build Fix Commands

## Quick Fix (Run These Commands)

```bash
# 1. Run the fix script (cleans cache and verifies SDK)
./fix-android-build.sh

# 2. Clean Expo prebuild
npx expo prebuild --platform android --clean

# 3. Build and run
npx expo run:android
```

## Manual Fix (If Script Fails)

### Step 1: Verify local.properties

```bash
# Check file exists and has correct content
cat android/local.properties

# Should show:
# sdk.dir=/Users/gabesullivan/Library/Android/sdk
```

If missing or incorrect:
```bash
echo "sdk.dir=/Users/gabesullivan/Library/Android/sdk" > android/local.properties
```

### Step 2: Clean Gradle Cache

```bash
cd android

# Stop Gradle daemon
./gradlew --stop

# Clean build
./gradlew clean

# Remove caches
rm -rf ~/.gradle/caches/transforms-*
rm -rf ~/.gradle/caches/modules-2
rm -rf android/.gradle
rm -rf android/app/build
rm -rf android/build

cd ..
```

### Step 3: Clean Expo Prebuild

```bash
# Remove android folder and rebuild
rm -rf android
npx expo prebuild --platform android --clean
```

### Step 4: Verify SDK Path

```bash
# Check SDK exists
ls -la /Users/gabesullivan/Library/Android/sdk

# Should show directories like:
# - platforms
# - build-tools
# - platform-tools
```

### Step 5: Set Java Home (if needed)

```bash
# Find Java 17+
/usr/libexec/java_home -V

# Set JAVA_HOME (add to ~/.zshrc)
export JAVA_HOME=$(/usr/libexec/java_home -v 17)

# Verify
java -version
```

### Step 6: Build

```bash
npx expo run:android
```

## Troubleshooting

### "SDK location not found"
- Verify `android/local.properties` exists
- Check path has no spaces or special characters
- Run: `cat android/local.properties | od -c` to check for hidden characters
- Ensure file ends with newline

### "Java version error"
```bash
# Install Java 17 via Homebrew
brew install openjdk@17

# Set JAVA_HOME
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
echo 'export JAVA_HOME=$(/usr/libexec/java_home -v 17)' >> ~/.zshrc
```

### "Gradle build failed"
```bash
# Complete clean
cd android
./gradlew --stop
rm -rf .gradle
rm -rf app/build
rm -rf build
cd ..
rm -rf android
npx expo prebuild --platform android --clean
```

### "Package not found" or Kotlin errors
- Ensure native files are in place:
  - `android/app/src/main/java/com/gameguardian/GameGuardAccessibilityService.kt`
  - `android/app/src/main/java/com/gameguardian/PackageScannerModule.kt`
  - `android/app/src/main/java/com/gameguardian/PackageScannerPackage.kt`
  - `android/app/src/main/res/xml/accessibility_service_config.xml`

### Build takes forever
- First build downloads dependencies (10-15 minutes)
- Ensure good internet connection
- Check Gradle daemon is running: `cd android && ./gradlew --status`

## Verification Checklist

- [ ] `android/local.properties` exists with correct SDK path
- [ ] SDK directory exists at `/Users/gabesullivan/Library/Android/sdk`
- [ ] Java 17+ is installed and JAVA_HOME is set
- [ ] Android emulator is running (`adb devices`)
- [ ] All native Kotlin files are present
- [ ] `AndroidManifest.xml` includes Accessibility Service
- [ ] `MainApplication.kt` registers PackageScannerPackage

## Expected Build Output

When successful, you should see:
```
BUILD SUCCESSFUL in Xs
```

Then the app will install and launch on the emulator.




