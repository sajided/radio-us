# CozyCast UI — components and uses

Reference implementation: [`components/CozyCastApp.tsx`](components/CozyCastApp.tsx). Global styles: [`app/globals.css`](app/globals.css). Shell: [`app/layout.tsx`](app/layout.tsx), [`app/page.tsx`](app/page.tsx). Product spec: [`prd.md`](prd.md).

**Aesthetic (current):** 2.5D **scene** on [`public/sony-tfm-110d-reference.png`](/sony-tfm-110d-reference.png) (`next/image`), light **zinc-100** page, **`.radio-scene`** max width `4xl`. **Layer 2** invisible hitboxes (PTT on red area, L/R edge strips for volume wheel + seek wheel). **Layer 3** frosted **dial overlay** on the right (status, `VOL` readout, track title, **horizontal** red 1px progress line, PLAY/NEXT, QUEUE/SEARCH). Hidden **`#cozycast-yt`**. Legacy CSS classes (`.radio-chassis`, etc.) in [`app/globals.css`](app/globals.css) are retained for button styling but the main layout is **image + overlays**.

---

## Layout hierarchy

| Layer | Role |
|--------|------|
| **Body** | `bg-zinc-100` / neutral text (see [`app/layout.tsx`](app/layout.tsx)). |
| **Page root** | Flex column, full min height. |
| **`.radio-scene`** | Wraps the responsive image + stacking context for `%` hitboxes. |
| **`next/image`** | Base photo; aspect from 736×981. |
| **Hitbox layer** (`z-10`) | Transparent **PTT** `button`, L/R `div` wheel targets. |
| **Dial overlay** (`z-20`) | Status / VOL / title / **progress** (red line) / transport / queue & search. |
| **`#cozycast-yt`** | YouTube IFrame target; `absolute` 0 size inside the image wrapper. |

---

## Interactions (see [prd.md](prd.md))

| Control | Use |
|--------|-----|
| **PTT hitbox** | `pttDown` / `pttUp` / `pttOnAir`; optional ring/brightness when active. |
| **Left strip** | `onWheel` → `setVolume`, `uiVolume` in overlay. |
| **Right strip** | `onWheel` → `seekToSec` from `getCurrentTime()`. |
| **Progress area** | Click Y → `seekToSec(ratio * seekMax)`. |
| **PLAY / PAUSE / NEXT** | Same as before (YouTube + queue advance). |
| **QUEUE / SEARCH** | Toggle panels; lists unchanged logically. |

---

## Shared CSS (still in use)

`radio-btn-rect`, `radio-btn-toggle` (+ `--on`) for control styling; `font-tuner-mono` for readouts. `.radio-needle` is no longer the primary seek control (replaced by red line + click).

---

## Fonts ([`app/layout.tsx`](app/layout.tsx))

Space Mono on `--font-tuner`, Geist sans body. See earlier sections for details if needed.

---

## Asset

| File | Use |
|------|-----|
| [`public/sony-tfm-110d-reference.png`](public/sony-tfm-110d-reference.png) | `next/image` source for the scene base. |
