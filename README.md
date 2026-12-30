# The Frog Theater

A self-contained WebGL2 & WebAudio magic theater with a local painting bundle — zero external services, zero frameworks, keyboard & phone ready, with reduced-motion support.

**Live Theater:** https://mhoydich.github.io/the-frog-theater/

## Inside the Theater
- **Dark Foyer** with six tall arched doors, a lower plainer seventh door (*The Penny*), a **Seated Matinee** autoplay mode, and a hidden **Encore** keyhole (*After Closing*) that unlocks once all seven doors have been opened or three paper boats set adrift.
- **Act I — The Ferryman**: Real-time ping-pong ripple simulation refracting the river below the waterline, drifting mist, vermilion sun glitter, and ink-wash faces revealed while holding to listen.
- **Act II — The Door**: Flickering draggable brass lantern, volumetric fog, wet stone reflections, and a soft blurred-mask cross-fade turning the breathing wall shadow between wolf and frog.
- **Act III — The Birds**: Boids flocking simulation with articulated wingbeats bursting along fine gold light rays on tap.
- **Act IV — The Hill**: Breathing frog-hill, drifting pollen, and calligraphic ink-line botanicals growing stroke by stroke while holding.
- **Act V — The Five Moons**: Five tuned bronze singing bowls with vibrating gold cymatic rings and flow-field smoke ribbons.
- **Act VI — The Breath**: Five-breaths-a-minute paced breathing guide with curl-noise starry smoke, moths, and fireflies reflected in the night pond.
- **Act VII — The Penny**: Drag the glowing copper penny to the ferryman's hand (`402 Payment Required` → copper bell → paper receipt *"one cent, received with thanks"* folding into a lit origami paper boat that leaves another floating light on the river). A theater toy: no wallet, no network calls, no real payment.
- **Epilogue — After Closing**: Hidden dawn pond encore room where every tap sets a lit origami paper lantern boat adrift to a harmonic chord of bronze and copper bowls.
- **The Cloakroom**: Driven at build time by `shop.json` across Garments, Archival Art Prints (with museum-framed lightbox preview), and Digital Editions.

## Audio Engine
Synthesized entirely in WebAudio (starts only after first user tap): modal singing bowls (inharmonic partials `1, 2.77, 5.2, 8.2` with slow detuned-pair beating and 30–45 s ring), rim-circled sung bowls, 7-second generated stereo convolution reverb, thumb piano, copper bell, and per-room ambient beds routed through a transparent master limiter.

## Updating the Cloakroom & Rebuilding
Edit `shop.json` (fill in `price`, `buyUrl`, or `mintUrl` — empty URLs show a quiet `Soon`, populated URLs render `Buy ↗` or `Collect ↗`) and rebuild the theater:

```bash
python3 build.py
```

Commit `index.html`, `paintings.js` and `stories/index.html` with the source changes.
The paintings are embedded in a local script so the foyer and acts also work from disk.
For a self-contained copy of the performance, run `python3 build.py --standalone` and open
`scratch/theater.html`. Its reading link points to the published stories.

The 75-second 1080p walkthrough and three `9:16` vertical teaser reels are attached to the GitHub Release (`v1.0`).
