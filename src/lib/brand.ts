/**
 * SplitIT's logo coin, drawn alike by the website (BrandMark, the money moments' coin) and the phone
 * (its moments' coin): a gold rim and a gold rupee that never change, whatever the palette. The
 * paths are in a 512 box, of which the coin fills LOGO_VIEWBOX: its rim is a circle of radius 186
 * about the box's centre, and its face one of 150.
 */
export const LOGO_VIEWBOX = '42 42 428 428';

/** The gold, light to deep and back to light: the website's --coin-1 to --coin-4 (accents.css). */
export const LOGO_GOLD = ['#fff6d6', '#ffd978', '#e0a02c', '#ffe6a3'] as const;

/** The liquid's surface across the face. */
export const LOGO_WAVE = 'M86 306 C166 214 211 216 256 258 S346 322 426 214';

/** The rupee, stroked 32 wide with round ends. */
export const LOGO_RUPEE = 'M190 158 H322 M190 208 H322 M232 158 C276 158 298 180 298 208 C298 240 270 260 232 260 H194 L294 368';

/** A tick in the rupee's place, for a coin that has turned over: stroked like it, a little bolder. */
export const LOGO_TICK = 'M176 262 L232 318 L340 200';
