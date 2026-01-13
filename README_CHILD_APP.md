# Game Guard™ - Child App

## Overview

The **Game Guard™** is a silent, efficient child protection app that uses Android Accessibility Service to block apps and browsers without any visible UI interference.

## Architecture

### Core Components

1. **Silent Block (The Ghost)**
   - Android Accessibility Service monitors `TYPE_WINDOW_STATE_CHANGED` events
   - Immediately performs `GLOBAL_ACTION_BACK` or `GLOBAL_ACTION_HOME` when blocked apps/browsers are detected
   - No overlay, no UI, completely silent

2. **4-Digit Master PIN**
   - Stored encrypted in Supabase `device_links.master_pin`
   - Synced to child device AsyncStorage
   - Required on cold start and when app returns from background
   - Emergency override: long-press on main screen to reveal PIN pad

3. **Browser Lockdown**
   - Automatic detection of all browser packages on scan
   - Auto-blocked on `PACKAGE_ADDED` events
   - Comprehensive browser package list included

4. **Real-Time Mirror**
   - Scans all installed packages on boot and `PACKAGE_ADDED`
   - Syncs to Supabase `kid_apps` table
   - New apps default to `is_blocked = true`
   - Real-time updates via Supabase subscriptions

5. **Pairing System**
   - 6-character alphanumeric code from Parent App
   - Child enters code → devices linked via Supabase
   - One-time handshake process

## Setup Instructions

### Prerequisites

1. **Expo Development Build Required**
   - This app uses native Android modules (Accessibility Service)
   - Cannot run in Expo Go
   - Must use `expo-dev-client` or custom development build

### Installation

```bash
# Install dependencies
npm install

# For development build
npx expo install expo-dev-client
npx expo prebuild
npx expo run:android
```

### Android Configuration

The app requires:
- `QUERY_ALL_PACKAGES` permission (for package scanning)
- `BIND_ACCESSIBILITY_SERVICE` permission (for blocking)
- Accessibility Service enabled in Android Settings

### Supabase Setup

1. Create tables as per `SUPABASE_SCHEMA.md`
2. Enable Realtime on `device_links` and `kid_apps` tables
3. Configure RLS policies (optional but recommended)

### First Run

1. App launches to Pairing Screen
2. Enter 6-character code from Parent App
3. App scans installed packages and syncs to Supabase
4. PIN entry required (from Parent App)
5. Main screen shows guarded app count
6. Enable Accessibility Service when prompted

## Usage

### Normal Operation

- App runs silently in background
- Accessibility Service blocks apps/browsers
- No UI interference - apps simply fail to open

### Emergency Override

- Long-press (2 seconds) on main screen
- PIN pad appears
- Enter 4-digit master PIN to unlock

### PIN Entry

- Required on cold start
- Required when app returns from background
- Same PIN as Parent App uses

## Technical Details

### Native Modules

- `PackageScanner`: Package scanning and Accessibility Service management
- `GameGuardAccessibilityService`: Silent blocking service

### Services

- `PinService`: PIN storage and verification
- `PackageScannerService`: Package detection and Supabase sync
- `PairingService`: Device pairing logic
- `AccessibilityService`: Native module bridge for blocked packages

### UI Style

- SEGA-style aesthetic
- Black background (#000000)
- Neon pink accents (#FF00FF)
- White, bold, monospaced text (ALL-CAPS)
- Courier font family
- No animations (K.I.S.S. protocol)
- Minimal battery impact

## Development Notes

- Mock package scanner available for development (when native module unavailable)
- All browser packages auto-detected and blocked
- Real-time sync via Supabase subscriptions
- Efficient package scanning (only new packages synced)

## Build for Production

```bash
# Android
eas build --platform android --profile production
```

## Troubleshooting

1. **Accessibility Service not working**
   - Check Android Settings > Accessibility > Game Guard™
   - Ensure service is enabled
   - Restart device if needed

2. **Packages not syncing**
   - Check Supabase connection
   - Verify `kid_apps` table exists
   - Check Realtime subscriptions

3. **PIN not working**
   - Verify PIN synced from Supabase
   - Check AsyncStorage permissions
   - Re-pair device if needed


