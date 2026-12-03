// iOS ignores the manifest for its launch screen and shows a blank page unless an
// apple-touch-startup-image matches the device's CSS size and pixel ratio exactly.
// Portrait only: the app opens in portrait, and iOS crops nothing for landscape launches.
export const SPLASH_DEVICES = [
  [440, 956, 3], // iPhone 16 Pro Max
  [402, 874, 3], // iPhone 16 Pro
  [430, 932, 3], // iPhone 16 Plus, 15 Pro Max, 15 Plus, 14 Pro Max
  [393, 852, 3], // iPhone 16, 15, 15 Pro, 14 Pro
  [390, 844, 3], // iPhone 14, 13, 13 Pro, 12, 12 Pro
  [428, 926, 3], // iPhone 14 Plus, 13 Pro Max, 12 Pro Max
  [375, 812, 3], // iPhone 13 mini, 12 mini, 11 Pro, XS, X
  [414, 896, 3], // iPhone 11 Pro Max, XS Max
  [414, 896, 2], // iPhone 11, XR
  [414, 736, 3], // iPhone 8 Plus
  [375, 667, 2], // iPhone SE (2nd and 3rd gen), 8
  [1032, 1376, 2], // iPad Pro 13"
  [1024, 1366, 2], // iPad Pro 12.9"
  [834, 1210, 2], // iPad Pro 11" (M4)
  [834, 1194, 2], // iPad Pro 11"
  [820, 1180, 2], // iPad Air, iPad 10th gen
  [744, 1133, 2], // iPad mini 6th gen
  [768, 1024, 2], // iPad mini 5th gen, older iPads
];

export const SPLASH_THEMES = { light: "#f7f5f0", dark: "#121110" };

export const splashFile = (w, h, dpr, theme) => `/splash/${theme}-${w * dpr}x${h * dpr}.png`;
