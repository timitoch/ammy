
export interface ThemeColors {
  dark: string;
  medium: string;
  light: string;
  hue: number;
  sat: number;
}

let activeRequestUrl = "";

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0, l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h * 360, s * 100, l * 100];
}

export async function extractColorsFromImage(url: string): Promise<ThemeColors> {
  activeRequestUrl = url;
  
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;

    img.onload = () => {
      if (activeRequestUrl !== url) return;

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return reject("No ctx");

      canvas.width = 32;
      canvas.height = 32;
      ctx.drawImage(img, 0, 0, 32, 32);

      const imageData = ctx.getImageData(0, 0, 32, 32).data;
      const hues: number[] = [];
      const sats: number[] = [];
      const lums: number[] = [];

      for (let i = 0; i < imageData.length; i += 4) {
        const [h, s, l] = rgbToHsl(imageData[i], imageData[i+1], imageData[i+2]);
        if (l > 15 && l < 90 && s > 15) {
          hues.push(h);
          sats.push(s);
          lums.push(l);
        }
      }

      if (hues.length === 0) {
        return resolve({ hue: 0, sat: 0, l: 0 } as any);
      }

      // Find two most distinct vibrant colors
      hues.sort((a, b) => a - b);
      
      // Color 1: Median vibrant
      const c1Hue = hues[Math.floor(hues.length / 2)];
      const c1Sat = sats[Math.floor(sats.length / 2)];
      const c1Lum = lums[Math.floor(lums.length / 2)];

      // Color 2: Something different (at least 60 degrees away if possible)
      let c2Hue = c1Hue;
      let c2Sat = c1Sat;
      let c2Lum = c1Lum;

      for (let i = 0; i < hues.length; i++) {
        if (Math.abs(hues[i] - c1Hue) > 60) {
          c2Hue = hues[i];
          c2Sat = sats[i];
          c2Lum = lums[i];
          break;
        }
      }

      if (activeRequestUrl !== url) return;

      resolve({
        hue: c1Hue,
        sat: Math.max(c1Sat, 50),
        l: c1Lum,
        color1: `hsla(${c1Hue}, ${Math.max(c1Sat, 70)}%, ${Math.min(c1Lum, 75)}%, 0.18)`,
        color2: `hsla(${c2Hue}, ${Math.max(c2Sat, 70)}%, ${Math.min(c2Lum, 75)}%, 0.12)`,
        isDark: c1Lum < 35 // Only go dark if color is actually very dark
      } as any);
    };

    img.onerror = () => {
      if (!img.src.includes("cache=")) {
        img.src = url + (url.includes('?') ? '&' : '?') + "cache=" + Date.now();
      } else {
        reject("Load fail");
      }
    };
  });
}

export function applyTheme(_colors: any) {
  // Dynamic coloring disabled by user request. 
  // Reverting to the original black & white design.
  resetTheme();
}

export function resetTheme() {
  const root = document.documentElement;
  const props = [
    '--bg-color', '--surface', '--border', '--text', 
    '--text2', '--text3', '--accent1', '--primary', 
    '--surface-active', '--playlist-bg'
  ];
  props.forEach(p => root.style.removeProperty(p));
}
