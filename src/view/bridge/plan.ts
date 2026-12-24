import { ISLAND } from '../../sim/data/layout.ts';

/**
 * The bridge in numbers. Room axes: x towards the bow, y up from the command platform, z to
 * starboard, origin on the platform floor under the middle of the table. The player stands on the
 * starboard side of the table and faces port, so in the room "ahead" is -z and "right" is the bow.
 *
 * Heights are chosen from sight lines, not from habit: from the player's eye the landing strip,
 * the catapults and the touchdown point must clear the sill. That is why the bridge is only 8 m
 * above the flight deck, the watch sits in a sunken pit, and the corner panes reach lower.
 */
export const ROOM = {
  /** Room origin in ship coordinates (three: x forward, y up, z starboard). */
  at: { x: (ISLAND.x0 + ISLAND.x1) / 2, y: 8, z: 22 },
  ceiling: 2.5, pit: -0.75,
  /**
   * Glass line at sill height, from the aft starboard end round by port to the bow end. The forward
   * corner post stands well aft of the end of both catapult strokes, so it never hides a drone leaving the deck.
   */
  glass: [[-5.7, 1.35], [-5.7, -1.15], [-3.7, -3.15], [3.7, -3.15], [5.7, -1.9], [5.7, 1.35]] as [number, number][],
  /** Sill height for each pane between those points. The corners look down on the deck. */
  sill: [0.34, -0.3, 0.34, -0.3, 0.34],
  /** Top of the glass, and how far it leans out there. */
  head: 2.02, rake: 0.42,
  /** Back wall and where the side walls start. */
  back: 2.75,
  /** Command platform. */
  platform: { x: 2.75, z0: -1.25 },
};

export const TABLE = { w: 2.4, d: 1.5, y: 0.88, rim: 0.085 };

/** The damage control plot on the aft wall, between the window and the back wall. Centre and size, facing the bow. */
export const BOARD = { x: -5.665, y: 1.0, z: 1.94, w: 1.06, h: 1.67 };
/** The warning panel on the header, right of the overhead display, where the eye rests. */
export const WARN = { x: 2.32, y: 2.225, z: -2.83, w: 1.32, h: 0.22, tilt: 0.3 };

/** Where the eye is when looking up, and at the window. */
export const EYE = { x: 0, y: 1.74, z: 1.12 };
/**
 * Where the officer of the deck walks to watch a landing: up behind the engineer, close to the aft
 * pane. An approach comes in from slightly to starboard of dead aft, which from beside the table is
 * behind the side wall. From here the pane holds the stern, the strip and the sky above it.
 */
export const STEP_EYE = { x: -3.9, y: 1.45, z: 0.25 };
export const FOV = { table: 58, bridge: 56, window: 62 };
/** At the glass: standing in the pit by the forward corner or the aft corner. */
export const WINDOW_EYE = { bow: { x: 4.1, y: 1.02, z: -2.25 }, aft: { x: -4.3, y: 1.02, z: -1.7 }, port: { x: 0, y: 1.02, z: -2.35 } };

/** Layers: things only cameras outside the bridge may see (the island's own outer skin). */
export const LAYER_ISLAND = 3;

/** How far the hangar deck lies under the flight deck, metres. The lifts travel this far. */
export { HANGAR_DROP } from '../../sim/data/layout.ts';
