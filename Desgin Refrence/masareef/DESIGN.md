---
name: Masareef
colors:
  surface: '#0b1326'
  surface-dim: '#0b1326'
  surface-bright: '#31394d'
  surface-container-lowest: '#060e20'
  surface-container-low: '#131b2e'
  surface-container: '#171f33'
  surface-container-high: '#222a3d'
  surface-container-highest: '#2d3449'
  on-surface: '#dae2fd'
  on-surface-variant: '#c7c4d7'
  inverse-surface: '#dae2fd'
  inverse-on-surface: '#283044'
  outline: '#908fa0'
  outline-variant: '#464554'
  surface-tint: '#c0c1ff'
  primary: '#c0c1ff'
  on-primary: '#1000a9'
  primary-container: '#8083ff'
  on-primary-container: '#0d0096'
  inverse-primary: '#494bd6'
  secondary: '#4fdbc8'
  on-secondary: '#003731'
  secondary-container: '#04b4a2'
  on-secondary-container: '#003f38'
  tertiary: '#ffb783'
  on-tertiary: '#4f2500'
  tertiary-container: '#d97721'
  on-tertiary-container: '#452000'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#e1e0ff'
  primary-fixed-dim: '#c0c1ff'
  on-primary-fixed: '#07006c'
  on-primary-fixed-variant: '#2f2ebe'
  secondary-fixed: '#71f8e4'
  secondary-fixed-dim: '#4fdbc8'
  on-secondary-fixed: '#00201c'
  on-secondary-fixed-variant: '#005048'
  tertiary-fixed: '#ffdcc5'
  tertiary-fixed-dim: '#ffb783'
  on-tertiary-fixed: '#301400'
  on-tertiary-fixed-variant: '#703700'
  background: '#0b1326'
  on-background: '#dae2fd'
  surface-variant: '#2d3449'
typography:
  display-lg:
    fontFamily: Inter
    fontSize: 48px
    fontWeight: '700'
    lineHeight: 56px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Inter
    fontSize: 32px
    fontWeight: '700'
    lineHeight: 40px
    letterSpacing: -0.01em
  headline-lg-mobile:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '700'
    lineHeight: 32px
  title-md:
    fontFamily: Inter
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
  body-lg:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '400'
    lineHeight: 24px
  body-sm:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  label-caps:
    fontFamily: Inter
    fontSize: 12px
    fontWeight: '600'
    lineHeight: 16px
    letterSpacing: 0.05em
  mono-data:
    fontFamily: jetbrainsMono
    fontSize: 14px
    fontWeight: '500'
    lineHeight: 20px
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  base: 4px
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  container-padding: 20px
  stack-gap: 12px
---

## Brand & Style
The design system is engineered for a mobile-first, voice-centric financial experience. It balances high-trust professional finance with the energetic momentum of a personal productivity tool. The aesthetic sits at the intersection of **Corporate Modern** and **Soft Minimalism**, utilizing a "Soft Dark" foundation to reduce eye strain and provide a premium, modern feel.

The UI should evoke a sense of clarity and empowerment. Every interaction is designed to feel frictionless, using subtle motion and clear spatial relationships to guide the user through their spending habits and financial goals.

## Colors
The palette is rooted in a **Soft Dark** theme. The background utilizes deep navy/indigo tones (`#0F172A`) rather than pure black to maintain a sophisticated, accessible depth. 

- **Primary (Indigo):** Used for primary actions, brand moments, and key interactive states.
- **Secondary (Teal):** Used for growth indicators, balance highlights, and secondary CTAs.
- **Category Palette:** These are functional colors used for iconography, progress bars, and transaction tagging. They should be used against dark surfaces with enough saturation to remain vibrant but high enough value to remain legible.
- **Gamification:** Goal Gold is reserved specifically for achievement states and savings milestones.

## Typography
**Inter** is the workhorse of this design system, chosen for its exceptional legibility on mobile screens and its neutral, systematic character.

- **Scale:** Use `display-lg` for large currency balances only.
- **Weights:** Use Bold (700) for headlines to create a strong hierarchy against the dark background. Use Medium (500) or Regular (400) for body text.
- **Numeric Data:** For transaction lists or line-item pricing, an optional monospaced secondary font (JetBrains Mono) can be used to ensure numbers align vertically for easy scanning.

## Layout & Spacing
This design system employs a **fluid-width, mobile-first approach** centered on a 4px baseline grid. 

- **Margins:** Standard mobile views use a 20px horizontal margin (`container-padding`).
- **Gaps:** Use `stack-gap` (12px) for items within a list or card group to maintain a tight, energetic feel without crowding.
- **Touch Targets:** Ensure all interactive elements have a minimum height of 48px, even if the visual container is smaller.

## Elevation & Depth
Depth is created through **Tonal Layering** supplemented by **Ambient Shadows**. Because the interface is dark, traditional black shadows are ineffective.

1.  **Level 0 (Base):** `#0F172A` (Background).
2.  **Level 1 (Cards/Surface):** `#1E293B`. Use a subtle 1px inner border (opacity 10% white) to define the top edge.
3.  **Level 2 (Active/Floating):** Use a soft, diffused shadow: `0px 10px 25px -5px rgba(0, 0, 0, 0.5)`. 

Incorporate **Glassmorphism** for navigation bars and sticky headers, using a backdrop blur of 12px and a 60% opacity fill of the surface color to maintain context of the content scrolling beneath.

## Shapes
The shape language is friendly and modern, utilizing **large corner radii** to soften the technical nature of financial data.

- **Standard Elements:** Use `rounded-lg` (16px) for cards and input fields.
- **Buttons:** Use `rounded-xl` (24px) or full pill-shape for primary action buttons to maximize the "frictionless" feel.
- **Indicators:** Progress bars and category tags should always be fully rounded (pill-shaped).

## Components

### Buttons
- **Primary:** Solid Indigo (`#6366F1`) with white text. High-contrast, bold weight.
- **Secondary:** Surface color with a Teal border and Teal text.
- **Voice FAB:** A specialized Floating Action Button, secondary color (Teal), featuring a pulse animation when active.

### Cards
Cards are the primary container. They feature a `rounded-lg` radius and a subtle stroke. For transaction cards, the left edge should feature a 4px vertical "category strip" using the functional colors defined in the palette.

### Input Fields
Inputs should be "Soft Dark" with a background of `#334155`. On focus, the border transitions to Primary Indigo with a soft outer glow.

### Chips & Tags
Used for categories. They should use a 10% opacity fill of the category color with 100% opacity text of the same color for high legibility without being overwhelming.

### Financial Progress Bars
Background should be the surface color with a 15% opacity. The fill should be a gradient of the Secondary Teal or the specific Category color.

### Success States (Gamification)
When a goal is reached, use the **Goal Gold** for iconography and celebratory micro-interactions (confetti or scale-up transforms).