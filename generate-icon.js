/**
 * Generate Mirror Mate App Icon
 * 
 * This script generates a professional app icon matching the Mirror Mate brand:
 * - Black background (#000000)
 * - Neon pink border (#FF00FF)
 * - White "MIRROR ♥ MATE" text in monospace font
 * - Red heart symbol
 * 
 * Requirements: Install sharp first: npm install sharp
 * Usage: node generate-icon.js
 */

const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const ICON_SIZE = 1024;
const BORDER_WIDTH = 4; // 2px border scaled for 1024px (matches component's borderWidth: 2)
const PADDING = 80; // 20px padding scaled for 1024px

// SEGA Mirror Mate Logo - Classic aesthetic matching MirrorMateLogo component
// Black background, neon pink border, white monospace text, red heart
const svgIcon = `
<svg width="${ICON_SIZE}" height="${ICON_SIZE}" xmlns="http://www.w3.org/2000/svg">
  <!-- Black background -->
  <rect width="${ICON_SIZE}" height="${ICON_SIZE}" fill="#000000"/>
  
  <!-- Neon pink border (matches borderColor: #FF00FF, borderWidth: 2) -->
  <rect x="${BORDER_WIDTH/2}" y="${BORDER_WIDTH/2}" 
        width="${ICON_SIZE - BORDER_WIDTH}" height="${ICON_SIZE - BORDER_WIDTH}" 
        fill="none" stroke="#FF00FF" stroke-width="${BORDER_WIDTH}"/>
  
  <!-- MIRROR text (matches component: fontSize 24, letterSpacing 2, bold, uppercase) -->
  <text x="${ICON_SIZE/2}" y="${ICON_SIZE/2 - 120}" 
        font-family="Courier, 'Courier New', monospace" 
        font-size="192" 
        font-weight="bold" 
        fill="#FFFFFF" 
        text-anchor="middle" 
        letter-spacing="16"
        text-transform="uppercase">MIRROR</text>
  
  <!-- Red heart (matches component: fontSize 40, color #FF0000) -->
  <text x="${ICON_SIZE/2}" y="${ICON_SIZE/2 + 20}" 
        font-family="Arial, sans-serif" 
        font-size="320" 
        font-weight="bold" 
        fill="#FF0000" 
        text-anchor="middle">♥</text>
  
  <!-- MATE text (matches component: fontSize 24, letterSpacing 2, bold, uppercase) -->
  <text x="${ICON_SIZE/2}" y="${ICON_SIZE/2 + 200}" 
        font-family="Courier, 'Courier New', monospace" 
        font-size="192" 
        font-weight="bold" 
        fill="#FFFFFF" 
        text-anchor="middle" 
        letter-spacing="16"
        text-transform="uppercase">MATE</text>
</svg>
`;

async function generateIcons() {
  const assetsDir = path.join(__dirname, 'assets');
  
  // Ensure assets directory exists
  if (!fs.existsSync(assetsDir)) {
    fs.mkdirSync(assetsDir, { recursive: true });
  }
  
  try {
    // Generate main icon
    console.log('Generating icon.png...');
    await sharp(Buffer.from(svgIcon))
      .png()
      .resize(ICON_SIZE, ICON_SIZE)
      .toFile(path.join(assetsDir, 'icon.png'));
    
    // Generate adaptive icon (same design, but optimized for Android adaptive icons)
    console.log('Generating adaptive-icon.png...');
    await sharp(Buffer.from(svgIcon))
      .png()
      .resize(ICON_SIZE, ICON_SIZE)
      .toFile(path.join(assetsDir, 'adaptive-icon.png'));
    
    console.log('✅ Icons generated successfully!');
    console.log(`   - ${path.join(assetsDir, 'icon.png')}`);
    console.log(`   - ${path.join(assetsDir, 'adaptive-icon.png')}`);
    console.log('\n📱 Your app.json is already configured to use these icons.');
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') {
      console.error('❌ Error: sharp module not found.');
      console.log('\n📦 Please install sharp first:');
      console.log('   npm install sharp');
    } else {
      console.error('❌ Error generating icons:', error.message);
    }
    process.exit(1);
  }
}

generateIcons();
