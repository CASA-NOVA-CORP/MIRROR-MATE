#!/bin/bash

# Game Guard™ - Android Build Fix Script
# Fixes SDK location and cleans build cache

set -e

echo "🔧 Game Guard™ - Fixing Android Build"
echo "======================================"

# Get absolute path to project
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

# 1. Verify and create local.properties
echo ""
echo "📝 Step 1: Verifying local.properties..."
LOCAL_PROPERTIES="$PROJECT_DIR/android/local.properties"
SDK_PATH="/Users/gabesullivan/Library/Android/sdk"

if [ ! -d "$SDK_PATH" ]; then
    echo "❌ SDK not found at: $SDK_PATH"
    echo "   Please install Android Studio or set correct SDK path"
    exit 1
fi

echo "sdk.dir=$SDK_PATH" > "$LOCAL_PROPERTIES"
echo "✅ Created/Updated: $LOCAL_PROPERTIES"
echo "   Content: $(cat "$LOCAL_PROPERTIES")"

# 2. Verify file format (no BOM, no extra spaces)
echo ""
echo "📝 Step 2: Verifying file format..."
if grep -q "sdk.dir=$SDK_PATH" "$LOCAL_PROPERTIES"; then
    echo "✅ File format is correct"
else
    echo "❌ File format issue detected"
    exit 1
fi

# 3. Clean Gradle cache
echo ""
echo "🧹 Step 3: Cleaning Gradle cache..."
cd "$PROJECT_DIR/android"

# Stop Gradle daemon
./gradlew --stop 2>/dev/null || true

# Clean build
./gradlew clean 2>/dev/null || echo "⚠️  Clean failed (may be expected if first build)"

# Remove Gradle cache
if [ -d "$HOME/.gradle/caches" ]; then
    echo "   Removing Gradle caches..."
    rm -rf "$HOME/.gradle/caches/transforms-*" 2>/dev/null || true
    rm -rf "$HOME/.gradle/caches/modules-2" 2>/dev/null || true
fi

# Remove local .gradle folder
if [ -d "$PROJECT_DIR/android/.gradle" ]; then
    echo "   Removing local .gradle folder..."
    rm -rf "$PROJECT_DIR/android/.gradle" 2>/dev/null || true
fi

# Remove build folders
if [ -d "$PROJECT_DIR/android/app/build" ]; then
    echo "   Removing app/build folder..."
    rm -rf "$PROJECT_DIR/android/app/build" 2>/dev/null || true
fi

if [ -d "$PROJECT_DIR/android/build" ]; then
    echo "   Removing build folder..."
    rm -rf "$PROJECT_DIR/android/build" 2>/dev/null || true
fi

echo "✅ Clean complete"

# 4. Verify Java
echo ""
echo "☕ Step 4: Checking Java..."
if command -v java &> /dev/null; then
    JAVA_VERSION=$(java -version 2>&1 | head -n 1)
    echo "✅ Java found: $JAVA_VERSION"
    
    # Check Java version
    JAVA_MAJOR=$(java -version 2>&1 | awk -F '"' '/version/ {print $2}' | awk -F '.' '{print $1}')
    if [ "$JAVA_MAJOR" -ge 17 ]; then
        echo "✅ Java version is compatible (17+)"
    else
        echo "⚠️  Warning: Java 17+ recommended. Found Java $JAVA_MAJOR"
    fi
else
    echo "⚠️  Java not found in PATH"
    echo "   Set JAVA_HOME if needed:"
    echo "   export JAVA_HOME=\$(/usr/libexec/java_home -v 17)"
fi

# 5. Check Apple Silicon
echo ""
if [[ $(uname -m) == "arm64" ]]; then
    echo "🍎 Apple Silicon detected"
    echo "✅ Build will use ARM64 architecture"
fi

# 6. Summary
echo ""
echo "✅ Build fix complete!"
echo ""
echo "Next steps:"
echo "1. Run: npx expo prebuild --platform android --clean"
echo "2. Run: npx expo run:android"
echo ""
echo "If build still fails, check:"
echo "- Android SDK is installed: $SDK_PATH"
echo "- Java 17+ is installed and JAVA_HOME is set"
echo "- Android emulator is running (adb devices)"
echo ""




