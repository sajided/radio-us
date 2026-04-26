1. Design Philosophy
The interface mimics a physical mid-century object resting in a minimalist space. We are abandoning standard web layouts in favor of a 2.5D "scene." The frontend acts as a rendering canvas where a photorealistic base sprite (the Sony TFM-110D) is driven by absolute-positioned invisible hitboxes and a carefully contained dynamic data overlay.

2. The Scene Layout (Viewport)

The Environment (body): A sterile, minimalist studio backdrop. Use a very light, cool-gray (e.g. Tailwind bg-zinc-100 or #f4f4f5). No heavy gradients or vignettes. The radio must look like it is sitting under stark, clean gallery lighting.

The Container (.radio-scene): A flex-centered wrapper that holds the radio at a constrained maximum width (e.g. max-w-4xl). This ensures the background image and hitboxes scale uniformly without stretching.

3. Layer 1: The Base Plate (The Image)

Asset: **`public/sony-tfm-110d-reference.png`** (served as `/sony-tfm-110d-reference.png`).

Implementation: Rendered via `next/image` with `object-fit: contain` inside a relative container, intrinsic dimensions 736×981. This establishes the aspect ratio that all subsequent layers will anchor to. **See:** [components/CozyCastApp.tsx](components/CozyCastApp.tsx).

4. Layer 2: The Hitbox Overlay (Invisible Controls)
These are strictly functional, invisible divs absolute-positioned using percentage coordinates (e.g. top-[48%] left-[18%]) relative to the base plate.

The PTT Switch (Left Red Button): * Mapping: Positioned exactly over the small red button on the black grille.

Interaction: cursor-pointer.

Visual Feedback: When the onMouseDown or onTouchStart event fires, inject a localized CSS backdrop-filter: brightness(0.7) or a tight, dark box-shadow: inset into the hitbox to simulate the physical button depressing into the chassis.

Volume & Seek Knobs (Left/Right Side Dials):

Mapping: Invisible rectangles over the protruding silver dials on the edges.

Interaction: Map the onWheel (scroll) event or a vertical drag listener to these hitboxes. Scrolling up/down on the left knob adjusts local volume; the right knob seeks through the YouTube timeline.

5. Layer 3: The Digital Dial (Data Overlay)
This is the only visible UI drawn by the browser. It sits precisely over the original right-hand tuning dial of the image.

The Mask: A div absolute-positioned to perfectly cover the original printed frequencies (FM/SW/MW).

Background Plate: Instead of true transparency, use a stark, matte silver (bg-zinc-200/90) with a heavy backdrop-blur-md to obscure the original printed numbers while matching the chassis's lighting.

Typography: Strictly mechanical and high-contrast. Use Geist for primary UI elements and a technical monospace (like Space Mono or VT323) for dynamic readouts. Text color is a harsh charcoal (text-neutral-900).

Overlay Components (Stacked Vertically):

Top (Status): Monospaced connection readout. (e.g., [ SYNC : ACTIVE ] in a muted green, or [ LINKING... ] in amber). When PTT is held, show [ TRANSMITTING ].

Middle (Now Playing): The current YouTube track title. If the string is too long, apply a smooth CSS marquee animation. A razor-thin red horizontal line (bg-red-600 h-[1px]) acts as a progress indicator, with vertical position tracking playback. Click the track area to seek.

Bottom (Search & Queue): A minimalist text input for YouTube searches (border-b border-neutral-400 bg-transparent, no outline). Below it, a sleek, scrollable queue list (overflow-y-auto with scrollbar-width: thin to keep the illusion clean).

6. Animation & Micro-interactions

Mechanical Snappiness: No slow fades. Hover states and state changes should be near-instant (e.g. duration-75 or duration-100) to mimic hardware switches.
The "On Air" State: When the PTT hitbox is held, a small red LED indicator in the digital dial overlay blinks, and the UI text violently snaps to [ TRANSMITTING ].
