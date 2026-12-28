// Monochrome design tokens — photography carries colour; UI remains neutral and calm.
export const palette = {
	bg: "#0A0A0A",
	canvas: "#000000",
	surface: "#141414",
	elevated: "#1C1C1C",
	active: "#272727",
	divider: "#303030",
	text: "#F5F5F5",
	secondary: "#A3A3A3",
	action: "#F5F5F5",
	actionText: "#101010",
	danger: "#E06C6C",
} as const;

export const space = {
	1: 4,
	2: 8,
	3: 12,
	4: 16,
	5: 20,
	6: 24,
	8: 32,
} as const;

export const radius = {
	sm: 8,
	md: 12,
	pill: 999,
} as const;

export const motion = {
	press: 90,
	select: 130,
	panel: 200,
	screen: 220,
} as const;
