#!/bin/bash
# Create simple SVG icon and convert to PNG at different sizes

# Create SVG
cat > icon.svg << 'SVGEOF'
<svg width="128" height="128" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#667eea;stop-opacity:1" />
      <stop offset="100%" style="stop-color:#764ba2;stop-opacity:1" />
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="24" fill="url(#grad)"/>
  <text x="64" y="90" font-size="72" text-anchor="middle" fill="white">🤖</text>
</svg>
SVGEOF

# Convert to PNG using ImageMagick if available, otherwise create simple colored squares
if command -v convert &> /dev/null; then
    convert icon.svg -resize 16x16 icon16.png
    convert icon.svg -resize 48x48 icon48.png
    convert icon.svg -resize 128x128 icon128.png
else
    # Fallback: create simple PNG files using Python PIL
    python3 << 'PYEOF'
from PIL import Image, ImageDraw, ImageFont

def create_icon(size, filename):
    # Create gradient background
    img = Image.new('RGB', (size, size), color='#667eea')
    draw = ImageDraw.Draw(img)
    
    # Draw rounded rectangle background
    draw.rectangle([(0, 0), (size, size)], fill='#667eea')
    
    # Add emoji text
    try:
        font_size = int(size * 0.6)
        # Try to use emoji font
        font = ImageFont.truetype("/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf", font_size)
    except:
        # Fallback to default
        font = ImageFont.load_default()
    
    text = "🤖"
    # Center the text
    bbox = draw.textbbox((0, 0), text, font=font)
    text_width = bbox[2] - bbox[0]
    text_height = bbox[3] - bbox[1]
    x = (size - text_width) // 2
    y = (size - text_height) // 2
    
    draw.text((x, y), text, fill='white', font=font)
    img.save(filename)

create_icon(16, 'icon16.png')
create_icon(48, 'icon48.png')
create_icon(128, 'icon128.png')
print("Icons created successfully")
PYEOF
fi
