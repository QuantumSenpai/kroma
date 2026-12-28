// Geometric monochrome Kroma mark (0..100 viewport): architectural vertical stem
// paired with 45° aperture-cut diagonal blades separated by uniform negative space.
export const markViewBox = 100;

export const markPolygons: readonly (readonly (readonly [number, number])[])[] =
	[
		// Vertical stem (14u stroke, +1.5u optical right balance for circular launcher masks)
		[
			[25, 16],
			[39, 16],
			[39, 84],
			[25, 84],
		],
		// Upper aperture blade (13.4u perpendicular stroke, 6u vertical slit from stem)
		[
			[61, 16],
			[80, 16],
			[45, 51],
			[45, 32],
		],
		// Lower aperture blade (13.4u perpendicular stroke, 5.7u diagonal slit from upper arm)
		[
			[50, 54],
			[80, 84],
			[61, 84],
			[45, 68],
			[45, 59],
		],
	] as const;

export function markPaths() {
	return markPolygons.map(
		(poly) =>
			"M" +
			poly.map(([x, y]) => `${x} ${y}`).join("L") +
			"Z",
	);
}
