#!/bin/bash

# Game Guard™ - Upgrade to Expo SDK 54
# This script upgrades the project from SDK 52 to SDK 54

set -e

echo "🚀 Game Guard™ - Upgrading to Expo SDK 54"
echo "=========================================="

# Get project directory
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

# 1. Backup package.json
echo ""
echo "📦 Step 1: Backing up package.json..."
cp package.json package.json.backup
echo "✅ Backup created: package.json.backup"

# 2. Clean npm cache and node_modules
echo ""
echo "🧹 Step 2: Cleaning caches..."
rm -rf node_modules
rm -rf .expo
rm -rf android/.gradle
rm -rf android/app/build
rm -rf android/build
rm -f package-lock.json
echo "✅ Caches cleaned"

# 3. Install dependencies with Expo SDK 54
echo ""
echo "📥 Step 3: Installing Expo SDK 54 dependencies..."
npm install

# 4. Use expo install to get compatible versions
echo ""
echo "🔧 Step 4: Installing compatible Expo packages..."
npx expo install --fix

# 5. Update specific packages to SDK 54 compatible versions
echo ""
echo "📦 Step 5: Updating packages to SDK 54 compatible versions..."
npx expo install expo@~54.0.0
npx expo install react-native@0.74.5
npx expo install @react-native-async-storage/async-storage@2.1.0
npx expo install expo-crypto@~14.0.0
npx expo install expo-dev-client@~6.0.0
npx expo install expo-device@~7.0.0
npx expo install expo-application@~7.0.0
npx expo install expo-font@~14.0.0
npx expo install expo-build-properties@~0.12.0

# 6. Clear Expo cache
echo ""
echo "🧹 Step 6: Clearing Expo cache..."
npx expo start --clear

echo ""
echo "✅ Upgrade to SDK 54 complete!"
echo ""
echo "Next steps:"
echo "1. Run: npx expo start"
echo "2. Scan QR code with Expo Go (SDK 54)"
echo ""
echo "If you encounter issues:"
echo "- Restore backup: cp package.json.backup package.json"
echo "- Clear cache: npx expo start --clear"
echo ""




