// src/constants/subtitleStyles.ts
//
// The caption looks a TV viewer can choose between, and the backgrounds
// drawn behind them. SubtitlePlayer draws with them; the player's settings
// panel lists them.

export interface SubtitleStyle {
  id: string;
  name: string;
  description: string;
  textStyle: {
    color: string;
    fontSize: number;
    fontWeight:
      | "normal"
      | "bold"
      | "100"
      | "200"
      | "300"
      | "400"
      | "500"
      | "600"
      | "700"
      | "800"
      | "900";
    backgroundColor?: string;
    textShadowColor?: string;
    textShadowOffset?: { width: number; height: number };
    textShadowRadius?: number;
    borderWidth?: number;
    borderColor?: string;
  };
}

export interface SubtitleBackgroundOption {
  id: string;
  name: string;
  description: string;
  backgroundColor: string;
}

// Predefined accessibility-focused subtitle styles
export const SUBTITLE_STYLES: SubtitleStyle[] = [
  {
    id: "standard",
    name: "Standard",
    description: "Default subtitle appearance with good readability",
    textStyle: {
      color: "#FFFFFF",
      fontSize: 16,
      fontWeight: "bold",
      backgroundColor: "transparent",
      textShadowColor: "rgba(0, 0, 0, 0.8)",
      textShadowOffset: { width: 0, height: 0 },
      textShadowRadius: 6,
    },
  },
  {
    id: "large-print",
    name: "Large Print",
    description: "Larger text size for easier reading",
    textStyle: {
      color: "#FFFFFF",
      fontSize: 27,
      fontWeight: "bold",
      backgroundColor: "rgba(0, 0, 0, 0.7)",
      textShadowColor: "rgba(0, 0, 0, 0.9)",
      textShadowOffset: { width: 1, height: 1 },
      textShadowRadius: 4,
    },
  },
  {
    id: "high-contrast",
    name: "High Contrast",
    description: "Maximum contrast for better visibility",
    textStyle: {
      color: "#FFFF00",
      fontSize: 18,
      fontWeight: "bold",
      backgroundColor: "rgba(0, 0, 0, 0.9)",
      borderWidth: 2,
      borderColor: "#000000",
    },
  },
  {
    id: "low-vision",
    name: "Low Vision",
    description: "Optimized for users with visual impairments",
    textStyle: {
      color: "#FFFFFF",
      fontSize: 24,
      fontWeight: "bold",
      backgroundColor: "rgba(0, 0, 0, 0.95)",
      borderWidth: 3,
      borderColor: "#FFFFFF",
      textShadowColor: "rgba(0, 0, 0, 1)",
      textShadowOffset: { width: 2, height: 2 },
      textShadowRadius: 8,
    },
  },
];

// Predefined subtitle background options
export const SUBTITLE_BACKGROUND_OPTIONS: SubtitleBackgroundOption[] = [
  {
    id: "transparent",
    name: "Transparent",
    description: "No background behind subtitle text",
    backgroundColor: "transparent",
  }, // DEFAULT
  {
    id: "slightly-transparent",
    name: "Slightly Transparent",
    description: "Semi-transparent background for better readability",
    backgroundColor: "rgba(0, 0, 0, 0.5)",
  },
  {
    id: "opaque",
    name: "Opaque",
    description: "Solid background for maximum contrast",
    backgroundColor: "rgba(0, 0, 0, 0.9)",
  },
];

// Default selections
export const DEFAULT_SUBTITLE_BACKGROUND: SubtitleBackgroundOption =
  SUBTITLE_BACKGROUND_OPTIONS[0]; // Transparent
export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = SUBTITLE_STYLES[1]; // Large Print
