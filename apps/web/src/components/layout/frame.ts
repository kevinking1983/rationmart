// web build (laptop and tablet layout): the one frame every band, card and row sits on, so all of
// them share the same left and right edges (the owner's rule: "one 1200-wide frame centred").
// 1200 wide with 24 px inside on a tablet or laptop, 16 px on a phone, the mockups' `.wrap`.

/** The frame: centred, at most 1200 px, with the page's side margin inside. */
export const FRAME = "mx-auto w-full max-w-[1200px] px-4 sm:px-6";
