# Quantenfeuer

A fast arena shooter for the browser: alone against bots, through a story campaign (solo or co-op), or with up to eight people in one room. Everything runs in the browser; for multiplayer a small server on Cloudflare Workers relays the traffic.

The game is an original project: maps, characters, monsters, weapons and all sounds are made by code at runtime, everything out of boxes. Only the surface textures are files; they come from [Poly Haven](https://polyhaven.com) and are public domain (CC0). The in-game interface is in German.

## Screenshots

| | |
|---|---|
| ![Main menu](docs/screenshots/menu.jpg) | ![Fighting in the random city](docs/screenshots/city.jpg) |
| Main menu with your own fighter | Random city map |
| ![Fixed map Karawanserei](docs/screenshots/karawanserei.jpg) | ![Fixed map Altstadt](docs/screenshots/altstadt.jpg) |
| Fixed map "Karawanserei" | Fixed map "Altstadt" |
| ![Outdoor map with vehicles](docs/screenshots/land.jpg) | ![Story cutscene](docs/screenshots/story.jpg) |
| Outdoor map with tanks and planes | Cutscene of the story mode |
| ![Locker](docs/screenshots/locker.jpg) | ![Story page](docs/screenshots/campaign.jpg) |
| Locker: character, hat and cape | Campaign overview |
| ![Fixed map Güterhalle](docs/screenshots/gueterhalle.jpg) | ![Co-op lobby](docs/screenshots/coop-lobby.jpg) |
| Fixed map "Güterhalle" | Lobby of a co-op story room |

## What's in it

- **Five maps:**
  - **Stadt (city, random):** blocks and narrow alleys with houses, yards, raised stands and towers, generated anew from a seed every round. The arena grows and shrinks with the number of players.
  - **Gelände (outdoors, random):** 300 × 300 metres of hills and mountains with a village, two bases, tanks, planes, jeeps with a mounted machine gun (a team mate can man it) and fast motorbikes.
  - **Karawanserei, Güterhalle, Altstadt (fixed):** hand-drawn maps in the tradition of classic competitive shooters – two bases, three routes, choke points, the same every round. They are drawn as text in `src/maps.js` and easy to edit.
- **Four game modes:** free-for-all, team deathmatch, conquest (hold three points) and "Einsatz" (rounds without respawn).
- **Story mode "Operation Kantenbruch":** 12 missions in 4 chapters with cutscenes, about three hours. Playable alone or **co-op**: open a story room, friends join with the room code, lives are shared.
- **Two rule sets:**
  - **Arcade:** all weapons, healing, loot boxes, jump pads.
  - **Taktik:** choose a loadout, bandage wounds, limited magazines.
- **Weapons with a wink:** the arcade arsenal is made of toys with a bang – the Tackermat 3000 (a stapler on full auto), the Blubber (soap bubbles that burst with a thump), the Popcorn-Flinte (blows monsters off their feet), the Flummi-Werfer (rubber balls that bounce, then explode), the Zitteraal (hold to charge a lightning bolt), the Weitspucker (a very long pea shooter with a telescope – there is always a sniper rifle), the Rumms rocket launcher and a throwing knife; plus frag, smoke and flash grenades. Rocket jumps work, and explosions send bots flying. The Taktik rules keep a sober set of rifles and pistols.
- **Destructible world:** you shoot single cuboids out of walls, crates and containers – a burst makes a loophole, a rocket a breach. That also works on big buildings: you can tunnel through them, they just never collapse as a whole. Pieces left hanging in the air fall, and what has lost most of itself collapses, taking roofs and walkways with it.
- **Battle Royale:** one life, a closing zone on the outdoor map, pistol and knife to begin with – more weapons come out of loot boxes and from kills.
- **Building:** V takes out the trowel: sandbags, walls, steps and (outdoors) trenches dug into the terrain.
- **Pay2Win shop:** advantages for Quanten, a play currency earned by playing. No real money.
- **Light and water:** wet floors and puddles mirror lanterns, tracers and explosions; light cones hang under lanterns; smoke fades softly into floor and walls; two lakes with waves and foam on the outdoor map; rockets and propellers blur with speed.
- **Atmosphere:** wind in grass and trees, drifting cloud shadows, hot air shimmering over explosions and a hot barrel, glowing edges on fresh holes, and a colour mood of its own for every kind of map.
- **Detail:** stained and streaked walls with plinths, soft dark seams where walls meet the floor, weeds and rubble along walls; outdoors leafy trees with roots and branches, grass, flowers, bushes, logs and mushrooms.
- **Aiming keeps the middle free:** with the right mouse button every weapon drops just under the crosshair.
- **Monsters:** the bots are angular monsters (Klotzkopf, Knochenkante, Schleimwürfel, Hornbrocken), not copies of the players. Hit zones are exactly the boxes you see – head, body, legs.
- **Bots** in three strengths. They plan routes down the middle of alleys, follow gunfire, look for an enemy where they last saw them, retreat when badly hurt, fetch loot, capture points and fight tanks with rockets.
- **Multiplayer:** room code or invitation link, lobby, team choice, map vote, text chat. When the host leaves, another player takes over automatically.
- **Profile and locker:** levels, a talent tree with three branches, seven legendary items, and angular characters, hats and capes that have to be found first.
- **Your own keys:** every action can be rebound on the "Steuerung" page.
- **Look:** a 90s retro style (480 lines, hard pixels, dithering) by default, switchable to "Modern". An announcer calls out multi-kills and killing sprees.

## Run it locally

You need Node.js (tested with version 26).

```
npm install
npm run build
npm run server
```

The game and its relay server then run at http://localhost:8787.

For development with hot reload, additionally run in a second terminal:

```
npm run dev
```

The development server forwards room connections to the local relay server on port 8787.

## Put it online

The game and the relay server run together as one Cloudflare Worker. A free Cloudflare account is enough.

```
npx wrangler login
npm run deploy
```

The address is printed at the end of the output. After changes, `npm run deploy` again is all it takes.

## Controls

| Key | Effect |
|---|---|
| W A S D | Move |
| Space | Jump, hold for bunny hops |
| C or left Shift | Crouch |
| Mouse, left click | Aim, fire |
| Right click | Sights; with the knife: throw |
| R | Reload |
| 1–8, mouse wheel | Switch weapon |
| G / Q / F | Frag grenade / smoke grenade / flash grenade |
| B | Bandage a wound (Taktik rules) |
| E | Get into and out of a vehicle |
| Tab | Scoreboard |
| Enter | Chat |
| Esc | Menu |

These are the defaults; all keys except the mouse buttons, the number keys and Esc can be changed in the menu under "Steuerung".

In a tank A and D steer and the gun is laid on whatever the crosshair shows; a second marker shows where the shell will land. The plane takes off while W is held and then follows your view; one marker shows where its guns point, another where a bomb would come down (right click or Space drops it). The jeep is fast and carries a machine gun: alone you drive and shoot, with a team mate on board (E next to an occupied jeep) they man the gun. The motorbike is the fastest thing on the map and has no weapon.

## Layout

| File | Contents |
|---|---|
| `src/main.js` | entry point |
| `src/core.js` | the composition root: everything that runs once when the game loads – renderer, scene, shared objects, event wiring, start of the loop. Its order matters, so it is one file |
| `src/state.js` | `gs`, the mutable game state that several modules read and write |
| `src/world/` | `world.js` boxes, textures, terrain · `mapgen.js` map generator · `nav.js` routes for the bots · `physics.js` movement, collision, rays |
| `src/game/` | `fighters.js` · `session.js` damage, kills, announcer, profile · `weapons.js` · `bots.js` · `vehicles.js` · `loot.js` · `flow.js` rounds and menu states · `loop.js` the main loop |
| `src/modes/` | `conquest.js` · `tactical.js` · `campaign.js` story mode, co-op and cutscenes |
| `src/net/` | `multiplayer.js` host, clients, snapshots · `lobby.js` · `chat.js` |
| `src/ui/` | `hud.js` · `menu.js` · `input.js` keys and bindings |
| `src/fx/`, `src/render/` | effects and sound · renderer and post-processing |
| `src/figures.js` | players, hats, capes and monsters, built from boxes; their hit zones |
| `src/maps.js` | the fixed maps, drawn as text (one letter is 2 m × 2 m) |
| `src/story.js` | story mode: characters, missions and the dialogue of the cutscenes |
| `public/tex/` | surface textures (CC0) |
| `index.html` | menu, HUD and styling |
| `server/worker.js` | relay server: one Durable Object per room, forwards messages, picks the host, referees |
| `wrangler.jsonc` | Cloudflare settings |
| `PROMPT.md` | a description of the game as a brief for a coding agent |

Functions live in the module of their topic and import each other directly. State that only one module touches stays private to it; state shared across modules is a field of `gs`.

three.js for rendering is the only runtime library; there is no game engine behind it.

## Testing

With `?debug` in the address the game starts without pointer lock, skips the lobby and exposes its state as `window.game`. `?debug&seed=4` additionally fixes the map. That makes it possible to test the game with remote-controlled browsers, several at once for multiplayer.

## Good to know

- **Cheating is made harder, not impossible.** The server reads along and checks what can be checked without knowing the map: running speed, rate of fire, damage per second, and whether every hit belongs to a shot that starts at the shooter and passes the victim. The server also keeps its own health account per player and orders deaths the host does not carry out, and it analyses shots statistically for aim assistance. Whoever stands out becomes a clown for 12 hours: red nose, wig, sign and a beam of light through all walls, confetti instead of bullets, honking, embarrassing chat lines, triple damage and 500 points off. In addition, the host discards hits through walls, and the other players' browsers report to the server when somebody is stuck in walls, hovers or shrugs off hits without damage. Limits: an aim assist that fires plausible shots goes unnoticed, and the host itself can only be checked to a degree – for that the server would have to simulate the whole round.
- **Progress lives on the server.** Points are only paid for kills on real players in the same room, never for bots and never in solo play. The profile hangs on a random id in the browser's storage; clear it and you start over. Story progress is stored in the browser only.
- **Free tier.** The relay server is meant for a handful of players. Before bigger sessions, check the current limits for Workers and Durable Objects in the Cloudflare dashboard.
- **No licence yet.** The code can be read; a licence for reuse has not been chosen.

## How it came about

The game was made in conversation with a coding agent (Claude Code). `PROMPT.md` sums up what was built and can serve as a starting point for a rebuild.
