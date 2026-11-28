// web build (laptop and tablet layout): the one frame every band, card and row sits on, so all of
// them share the same left and right edges (the owner's rule: "one 1200-wide frame centred").
// 1200 wide with 24 px inside on a tablet or laptop, 16 px on a phone, the mockups' `.wrap`.

/** The frame: centred, at most 1200 px, with the page's side margin inside. */
export const FRAME = "mx-auto w-full max-w-[1200px] px-4 sm:px-6";

// Side panels that stay in view (search filters, the checkout's bill, the product photo) start
// under the sticky header: about 13 rem tall on a phone and a tablet (two lines and the switch),
// about 9.5 rem on a wide laptop (one line); they use top-56 and xl:top-40 for that.
