# Game Guard™ - Android Build Instructions

## Quick Setup

1. **Run the setup script:**
   ```bash
   ./setup-android-build.sh
   ```

2. **Clean and rebuild:**
   ```bash
   npx expo prebuild --platform android --clean
   ```

3. **Build and run:**
   ```bash
   npx expo run:android
   ```

## Manual Setup (if script fails)

### 1. Create `android/local.properties`

Create the file `android/local.properties` with:
```properties
sdk.dir=/Users/gabesullivan/Library/Android/sdk
```

Or if your SDK is in a different location:
```bash
echo "sdk.dir=$HOME/Library/Android/sdk" > android/local.properties
```

### 2. Verify Java Installation

Ensure Java 17+ is installed and accessible:
```bash
java -version
```

If Java is not found, set JAVA_HOME:
```bash
# For Homebrew Java
export JAVA_HOME=$(/usr/libexec/java_home -v 17)

# Or for Android Studio bundled JDK
export JAVA_HOME="$HOME/Library/Android/sdk/jre"
```

Add to your `~/.zshrc` or `~/.bash_profile`:
```bash
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export ANDROID_HOME=$HOME/Library/Android/sdk
export PATH=$PATH:$ANDROID_HOME/emulator
export PATH=$PATH:$ANDROID_HOME/platform-tools
export PATH=$PATH:$ANDROID_HOME/tools
export PATH=$PATH:$ANDROID_HOME/tools/bin
```

### 3. Verify Android SDK

Check that Android SDK is installed:
```bash
ls -la $HOME/Library/Android/sdk
```

If missing, install via Android Studio:
1. Open Android Studio
2. Go to Preferences → Appearance & Behavior → System Settings → Android SDK
3. Install SDK Platform 34 and Build Tools 34.0.0

### 4. Clean Build

If you encounter build errors:
```bash
cd android
./gradlew clean
cd ..
npx expo prebuild --platform android --clean
```

### 5. Apple Silicon Specific

For Apple Silicon Macs, ensure you have:
- Rosetta 2 installed (for x86_64 emulators)
- Or use ARM64 emulator images

Check architecture:
```bash
uname -m  # Should show "arm64"
```

## Troubleshooting

### "SDK location not found"
- Run `./setup-android-build.sh` to auto-detect SDK
- Or manually create `android/local.properties` with correct path

### "Java version error"
- Install Java 17 via Homebrew: `brew install openjdk@17`
- Set JAVA_HOME: `export JAVA_HOME=$(/usr/libexec/java_home -v 17)`

### "Gradle build failed"
- Clean build: `cd android && ./gradlew clean && cd ..`
- Delete `android/.gradle` folder
- Rebuild: `npx expo prebuild --platform android --clean`

### "Kotlin version mismatch"
- Check `android/gradle.properties` has `android.kotlinVersion=1.9.25`
- Check `app.json` expo-build-properties matches

### Build takes too long
- First build downloads dependencies (can take 10-15 minutes)
- Subsequent builds are faster
- Ensure good internet connection

## Build Configuration

- **Min SDK:** 24 (Android 7.0)
- **Target SDK:** 34 (Android 14)
- **Compile SDK:** 34
- **Kotlin:** 1.9.25
- **Gradle:** 8.10.2
- **Build Tools:** 34.0.0

All configured in:
- `app.json` (expo-build-properties)
- `android/gradle.properties`
- `android/build.gradle`




