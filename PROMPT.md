# Prompt: rebuilding "Quantenfeuer"

Give the following text to a coding agent as its brief (for example Claude Code in an empty folder). It describes the game as it came about in this project.

---

Build me, in this empty folder, a self-contained, fast arena shooter for the browser called **"Quantenfeuer"**. It is an original game: do not take names, maps, characters or graphics from existing games. The whole interface is in German.

## Technology

- Vite as the build tool, **three.js** as the only graphics library, no game engine. Write physics, hit detection, bots, network and map generator yourself.
- Code structure: no single big file. A composition root (`core.js`) holds everything that runs once at load, in order; functions live in topic modules (`world/`, `game/`, `modes/`, `net/`, `ui/`, `fx/`, `render/`) that import each other directly; mutable state shared by several modules is a field of one state object (`gs` in `state.js`), state only one module touches stays private to it.
- Synthesise all sounds at runtime with the Web Audio API. No sound files.
- Surfaces: photographed, freely usable (CC0) PBR textures from polyhaven.com in `public/tex/` (concrete, brick, corrugated metal, wooden planks, plaster, cobblestones, grass/rock; colour, normal map and one image with ambient occlusion and roughness each; 1024 px, WebP, colour half desaturated and brought to the same brightness so the colours of the map can tint them). Until they are loaded, stand-in textures painted on a canvas apply.
- Characters, hats, capes and monsters are built by code from boxes, in the angular style of the game (no model files): a handful of rigid parts (legs, torso, head, arms) moved by code, the boxes of each part merged into one mesh with a colour per corner.
- Fonts: Barlow Condensed in the modern style, VT323 in the retro style (both local via `@fontsource`), menu and HUD as HTML/CSS over the game picture.
- Multiplayer through a small relay server on **Cloudflare Workers with one Durable Object per room** (WebSockets). The same worker also serves the built files. `npm run deploy` builds and uploads, `npm run server` starts locally with `wrangler dev`.
- A debug mode by URL parameter (`?debug`) that starts without pointer lock, skips the lobby, allows a fixed map seed and exposes game state for automated browser tests. Test everything essential with remote-controlled browsers (several instances for multiplayer) and look at screenshots.

## Movement and basic rules

- First person with pointer lock, raw mouse data where possible. WASD, jump with Space (hold = bunny hop with Quake-style air control), crouch with C or Shift (half speed, smaller hit area, standing up only where there is room), a short grace period for jumps off edges.
- The own player with a fixed simulation rate of 120 steps per second and an interpolated camera.
- Collision against axis-aligned boxes with step climbing; fighters and vehicles are solid for each other.
- 100 health, regeneration after four seconds without a hit, respawn after three seconds at a point out of the enemies' sight.
- Spawn protection of 2.5 seconds as a shimmering shell; it ends as soon as you move or attack.
- Hit zones head, torso, legs (legs a good half of the damage). The zones are exactly the visible boxes of the figure: three boxes per figure derived from its measurements, turned with the figure and scaled when crouched or enlarged; a ray is tested in the figure's own frame. A debug switch (`?debug&zones`) draws them.
- Round: five minutes, points per kill (more for headshots), end screen with ranking and personal statistics (K/D, accuracy, best streak).

## Rules: Arcade and Taktik (switchable in the menu and in the room)

- **Arcade:** all weapons, health heals by itself, loot boxes, jump pads, grenades recharge.
- **Taktik:** before spawning you choose a primary weapon (VK-7, Wespe, Longbow, Brecher or rocket launcher); everybody has a pistol and a knife. Plus exactly one item: armour vest (torso hits a third less), laser sight (half the spread, visible dot), silencer (no radar signal, quieter), silent soles (no footsteps) or ammunition belt (more magazines, one more grenade).
- Taktik continued: no healing by itself; hits bleed until you bandage for 2.4 s with B (defenceless and slow meanwhile); leg hits slow you down; limited magazines, reloading throws the rest away; fall damage; about 35 % more damage; enemies appear on the radar only when shooting; no loot boxes and jump pads. Bots bandage themselves after a few seconds.

## Weapons

**Arcade arsenal** (keys 1–8; original toys with a bang – fast like an arena shooter, with a wink; no copies of other games' weapons):

1. **Tackermat 3000**: a yellow stapler on full auto. 50 nails, 13 damage, 780 shots a minute, hardly any recoil.
2. **Blubber**: fires soap bubbles that fly straight and burst with a small splash (30 damage, 2.4 m); 24 per tank, 400 a minute. Bubbles under your own feet give a little hop.
3. **Popcorn-Flinte**: 12 pellets with damage falling off over distance, pops like a bag of popcorn, and blows bots off their feet.
4. **Flummi-Werfer**: lobs rubber balls that bounce three times (each bounce a higher note) or go off next to an enemy: 90 damage within 4.2 m.
5. **Zitteraal**: hold to charge within 0.9 s, release for an instant bolt of lightning: 50 to 130 damage, a lingering cyan beam.
6. **Weitspucker**: the sniper rifle of the arcade game – a very long pea shooter with a brass telescope. 5 cherry stones, 88 damage (head ×3), 50 shots a minute, scope with a 20° field of view, inaccurate from the hip. Some kind of sniper rifle is always available.
7. **Rumms**: the rocket launcher (see below).
8. **Throwing knife**: a broad angular blade with a saw back, held up in a fist.

Aiming (right mouse button) must leave the middle of the picture free with every weapon: the game measures each weapon model and lowers it until everything near the line of sight stays about 1.7° under the crosshair. Every weapon shows the gloved hands and forearms that hold it; the arms start inside the fists and leave the picture at the edge.

Explosions and the Popcorn-Flinte throw bots through the air (other players only feel their own blasts). Kill banners name the weapon ("Festgetackert", "Weggeblubbert", "Geflummt", "Aufgepoppt", "Unter Strom"). Each weapon has its own first-person model in bright colours, built from boxes and cylinders, its own tracer and its own synthesised sound.

**Sober set** (Taktik: primary weapon, pistol, knife; weight slows you down):

1. **VK-7** (automatic): 30 rounds, 19 damage, reload 1.5 s, speed 7.2 m/s.
2. **Longbow** (scoped sniper rifle): 5 rounds, 85 damage, headshot lethal, lingering tracer, a little slower.
3. **Brecher** (shotgun): 9 pellets, damage falls off with distance.
4. **Throwing knife**: left click stabs, right click throws (a direct hit is lethal, it sticks, returns after a good 3 s), fastest running speed.
5. **Rocket launcher "Rumms"** (also in the arcade arsenal): one shot, 3.4 s reload, smoke trail, explosion, slowest running speed (about 5.5 m/s).

Only under Taktik rules: **P9** (pistol, 12 rounds, 28 damage, semi-automatic) and **Wespe** (submachine gun, 32 rounds, 15 damage, very high rate of fire).

Also: **grenade (G)**, two of them, they bounce, 2.3 s fuse, walls give cover, self-damage possible. **Smoke grenade (Q)**: a cloud for about 13 s, bots cannot see through it. **Flash grenade (F)**: white screen and a whistling tone depending on view direction, distance and line of sight; blinds bots too.

**Donner** (revolver, 6 rounds, 40 damage, head ×2): holding the fire button charges it within 1.1 s, releasing fires; fully charged 2.4 times the damage, less spread, more recoil. The cylinder turns, the hammer cocks, a ring at the crosshair shows the charge. Taktik only: selectable as secondary weapon instead of the P9.

The weapons in hand are built from many boxes and cylinders (barrel, rail, sights, stock, grip, gloves), merged into one mesh per material; magazine and bolt/pump move, the muzzle flash consists of crossed glowing planes.

## Progress (stored on the server)
- Every browser has a random profile id. The server pays out points: 100 per kill, 150 per headshot – only when shooter and victim are connected humans in the room. Bots and solo play earn nothing. Level L needs 100·L·(L−1) points.
- Every level gives one talent point. A talent tree with three branches of three consecutive tiers each: precision (spread −15 %, recoil −25 %, faster aiming), speed (reload −12 %, faster weapon switch, 5 % faster), toughness (grenades back sooner, faster bandaging, 8 % less damage).
- Seven legendary items, one active: they drop with a 4 % chance per kill and for certain at every third level.
- Locker: everybody chooses a character (rogue, hooded rogue, knight, barbarian, mage – people with short legs in heavy boots, broad shoulders, a big wedge of a head with slanted eye slits and a pointed forelock, the corner of the game's logo on the chest), a hat (knight's helmet, barbarian helmet, wizard's hat, top hat, crown, cowboy hat, party hat, halo) and a cape (four of them), all angular, freely combinable, with a rotating preview in the menu. Only the rogue belongs to everybody; the other 16 pieces have to be found. The server rolls the dice and remembers the finds: 7 % when opening a loot box (at most one try per 40 s and profile, also in solo play), 8 % for a kill on a human, for certain at every level-up. A find is announced in big letters, the "Spind" tab shows "neu". The look goes to the host when joining and on every change, and with the roster to everybody; In team modes the character is dyed in the team colour. Bots are monsters with bodies of their own: Klotzkopf (a squat one-eyed brute with an underbite), Knochenkante (thin, bone white, glowing eyes), Schleimwürfel (a cube of slime on short legs) and Hornbrocken (red, horned, spiked, with a tail). In the story the rank and file are monsters; allies and bosses are people.

## Cheat protection (in the server)
- While relaying, the server checks: running speed above 24 m/s, jumps, rate of fire, damage per second, single damage, and that every hit belongs to a shot that starts at the shooter and ends at the victim. Implausible hits are discarded and give penalty points that slowly expire.
- From three penalty points on the player becomes a clown: all their hits are void, everybody sees 🤡 before the name, each of their shots honks and scatters confetti. That stays after rejoining. If it is the host, they are disconnected and somebody else takes over.
- Witnesses: every browser knows the map and reports to the server players who stand in a wall, under the floor or outside for a while, hover without falling, or shrug off five hits in a row without damage. With two witnesses (or the only other player) the reported player becomes a clown.
- Health account in the server: for every human the server keeps an account of its own. Verified hits are debited with the smallest possible damage (×0.59); healing according to the host is only credited within plausible bounds (self-healing, a limited loot allowance, real respawns). When the account is empty the server orders the death; an honest host carries it out. If its next state still shows the player alive 2.5 s later, the host counts as a cheater. When the host discards a hit for lack of line of sight, it reports that (credited at most three times in 20 s per victim).
- Aimbot detection in the server from the shot data: accuracy from 85 % or headshot rate from 75 % over 30–50 shots from 9 m, or five times in 90 s a turn of more than 80° with a hit within 0.2 s (each turn counts once, however many bullets of the burst land). Only shots at enemies who are moving and have no spawn protection are counted – standing, protected, team mates and bots say nothing about aiming. An impact next to an enemy is not yet a hit: for other players a shot only counts as a hit when their own hit message follows (only the host is judged purely geometrically). Head or body is decided by the height above the feet the victim had at that moment; crouching characters are correspondingly smaller.
- "Hit without a shot" checks whether the line of fire passed the victim, not its end point – for the shotgun only the first pellet is reported, and that one often flies past the victim.
- Severity: two penalty points suffice, one expires every 90 s; speed limit 22 m/s. All position comparisons use the positions of the last 1.2 s, because a shooter sees their enemies with a delay; per shot there is at most one share of a penalty point (not per pellet). Sentences under older rules lapse, the deduction is refunded. The clown status lasts 12 hours for the profile (in new rooms too) and costs 500 points. Clowns never become host, take triple damage, and killing them pays double.
- Clown costume visible to all: red nose, colourful wig, wobbling sign "SCHUMMLER", beam of light through walls, always on the radar, regular honking, embarrassing apologies in the chat with every burst, and for the clown a banner across the screen.
- The host additionally discards hits without line of sight (checked generously so that lag punishes nobody).

## Maps (identical for all players)

- **Stadt (random, from a seed, point-symmetric):** a grid of 6.5 m blocks with 3.5 m alleys: walk-through houses with at least two doors and windows, long halls across two blocks, yards with cover, raised stands with stairs, container yards, tall towers as landmarks, gateways and obstacles in the alleys, crawl holes and crawl walls. Three sizes (30, 50, 70 m edge length) for up to 2, up to 5 or more fighters; the arena grows and shrinks ring by ring during play without the inner part changing. A generated map is accepted when everything that matters is reachable (loot, jump pads, spawn points); a few walled-in corners are tolerated, nobody spawns there. Spawn points are always computed for the current size.
- **Gelände (random):** a 300 × 300 m height field with hills, trees and rocks, mountains all around; steep slopes cannot be walked. A village in the middle, two bases, flat corridors as runways, two caves with a good loot box that can only be entered crouching.
- **Fixed maps** (`src/maps.js`), original designs in the tradition of classic competitive shooter maps, 70 × 70 m, the same every round: **Karawanserei** (desert post under a bright sky with drifting dust: two bases, a long western route into a yard, a middle lane with a plaza, roofed tunnels in the east), **Güterhalle** (night and rain: a hall full of container aisles between two yards, side roads, gates and back doors), **Altstadt** (winter morning: narrow alleys, arcades and yards around a market square with a fountain). Each map is drawn as 35 lines of text, one letter per 2 m × 2 m square: building, open ground, roofed ground, doorway, window, crate, stacked crates, low wall, container, pillar, raised deck, lantern, team spawns, free-for-all spawns, loot, and the three conquest points. Neighbouring squares of the same kind are merged into one block; buildings get varied heights and colours and a lit window here and there. Each team spawns in its own base; in free-for-all all spawn points are used. The map is chosen in the menu next to "Stadt" and "Gelände" and takes part in the map vote.
- Colour moods (evening, night, morning, desert day) with their own weather (embers, rain, snow, dust).
- **Destructible world:** almost everything has health, and damage bites single cuboids out of it instead of removing whole blocks: a hit at a known spot adds up on that box until a bite of 0.6 m (larger for stronger hits, up to 3 m for blasts) is cut out on a 0.3 m grid; the box is replaced by the up to six cuboids around the hole, thin walls are shot right through. Pieces that no longer connect to the bottom of their box fall, and a box of which less than 40 % is left collapses completely. Massive things (the buildings of the fixed maps, towers' pedestals, decks, stairs, rocks) take holes in the same way – you can tunnel into and through them – but never collapse as a whole. The bite always lies inside the box, and the piece behind a hole is darkened so that the hole reads as one. Every change is one world operation (destroy box / cut hole) that the host announces; all machines apply them in the same order, and late joiners replay the list. Roofs collapse when enough walls are missing, walkways when two of three supports are gone. Only the floor and the outer walls of the arena cannot be damaged.
- Jump pads only where they lead somewhere: in the random city a pad stands at the crossing next to a raised stand, a tower or (sometimes) a house and throws whoever steps on it onto that deck or roof; on the fixed maps pads stand next to containers, the ramp and buildings. A pad works out its throw from the target (up over the edge, down onto the spot), carries you all the way – also past the wall you rise along – and a notch on the pad shows the direction.
- Loot boxes (picked up by walking into them, three rarities: first-aid kit, ammunition box, armour, speed boost, double damage).

## Surface detail

- Walls: besides the world-space texture and the light bevel, the box shader paints big soft stains, rain streaks running down from the top edge, grime at the foot and – for masonry standing on the ground – a darker plinth with a light line on top. Roofs and decks get a dirty border.
- Where walls meet the floor: a soft dark seam on the ground (a wide halo plus a tight line), painted from the footprints of everything standing on the floor and repainted when the world changes.
- Decoration without collision (instanced boxes): weeds, rubble and scraps of paper at the foot of walls in the city and on the fixed maps; outdoors trees get roots, a knot ring, branches with tufts, six to nine lumps of foliage in varying greens (some trees are autumn-coloured, some carry apples or blossom), and the ground is covered with grass tufts, flowers, pebbles, bushes with berries, fallen logs and mushrooms. Leaves disappear with their tree.

- Wind: grass, flowers, foliage and bushes sway in gusts that travel across the map (vertex shader; blades bend from the root, lumps of foliage drift as a whole).
- Cloud shadows: big soft patches of shade drift over ground, walls and decoration, the same pattern in every material; fainter at night.
- Hot air: over explosions (about three seconds) and over the player's own barrel after sustained fire the picture shimmers and rises (lens pass, the four strongest spots in view).
- Embers: the rim of a freshly shot hole glows white-yellow, then orange, then dull red and goes out; blasts leave glowing bits on the ground. The glow is picked up by the bloom.
- Colour mood per weather: the lens pass tints shadows and lights, sets contrast and saturation – warm gold for the dusty fixed maps, magenta dusk for ash, cold teal and less colour for rain, pale and cool for snow, vivid for the outdoor map.

- Mirror images: a second camera, mirrored at the floor (outdoors: at the water level), renders only what glows – lanterns, lit windows, tracers, fireballs, embers, rocket streaks – into a small picture; the world is drawn black into it first so that nothing shines through walls. The floor, puddles and water add this picture on top, smeared by their bumps and stronger at flat angles. Rain makes the floor a mirror, dry dust hardly at all.
- Light cones: the air under every lantern glows as a soft cone, stronger in mist and at night.
- Soft particles: smoke and dust fade out where they meet the floor and (with the depth picture of the occlusion pass, at the two higher effect levels) where they meet walls.
- Water: two shallow lakes on the outdoor map (mirror images of each other, waist-deep at most, you can wade and drive through): waves in the surface normal, two lines of foam along the shore, clear where shallow, mirroring the sky.
- Speed: fast projectiles (rockets, shells, bombs, rubber balls, bubbles) drag a smear behind them, the propeller blurs into a disc, and the edges of the picture smear at speed on wheels and wings.

## Battle Royale

A fifth game mode, always on the outdoor map: everybody for themselves, one life, no respawn (the fallen watch). A zone – a glowing grid wall, a circle on the radar, a line under the clock with the number of survivors – waits 25 seconds and then closes within about three and a half minutes from the whole map to a circle of 9 metres around a random spot; outside it hurts, more the later it gets. Everybody starts with pistol and knife only; every loot box and every kill hands out one more weapon of the arcade arsenal. The last one standing wins (500 points); bots head back into the zone.

## Building

V (rebindable) switches to the trowel: a ghost shows where the piece would go (green: fine, red: not here), the mouse wheel or 1–4 choose the piece, a click builds, right click or V puts the trowel away. Pieces: sandbags (2.4 × 1.0 × 0.7 m), wall (2.4 × 2.6 × 0.4 m), step (1.6 × 0.6 × 1.6 m) and – outdoors only – a trench (6 m long, 1.5 m deep, sloping sides, dug into the terrain itself). The long side lies across the view; pieces stand on the ground or on top of other things and may not wall anybody in. Material: 12 pieces, one grows back every five seconds. Built pieces are ordinary destructible boxes. Building is a world operation like a hole: the builder asks, the authority checks (distance, rate, free space) and announces it, late joiners replay it.

## Shop ("Pay2Win")

A menu page that sells advantages for "Quanten", a play currency: 10 per kill, 200 for winning a Battle Royale, 150 as a daily gift, 100 to begin with. No real money anywhere. For sale are only things the referee on the server does not police (nothing changes damage, health or speed): half as much again in every magazine, reloading in 60 % of the time, all enemies permanently on the radar, four grenades that come back faster, double building material, a real weapon at the start of a Battle Royale – and two things that do nothing: golden weapons and the VIP status. Purchases and balance live in the browser (localStorage).

## Vehicles (outdoor map only; per base two tanks, one plane, two jeeps, two motorbikes; E to get in and out)

All vehicles are built from many boxes (sloped armour, tracks with road wheels, canopy, undercarriage …) in the angular style of the game; open vehicles show a block figure for everybody on board.

- **Tank:** W/S drive, A/D steer. The gun is laid on the spot under the crosshair (a ray from the camera finds it), the turret turns there and the barrel allows for the drop of the shell; a second marker shows where the shell will land and lights up when the gun is on target. Cannon with 2.8 s reload, drives through destructible walls, runs over enemies. Immune to bullets; only blasts (grenades, rockets, tank shells, bombs) hurt it.
- **Plane:** W to take off, then it follows the view direction, W/S control the speed, machine gun and bombs; one marker shows where the guns point, a second one where a bomb released now would hit the ground (they fall almost straight down, keeping only a good fifth of the flying speed), ground warning, a flat slow landing is possible.
- **Jeep:** fast (about 95 km/h), two seats. Alone the driver also fires the machine gun on the roll bar, which points wherever they look; a team mate who gets in mans the gun instead (team modes and co-op). A crash at speed costs armour.
- **Motorbike:** the fastest vehicle (about 120 km/h), leans into bends, one rider, no weapon.
- Vehicles are solid obstacles; you can stand on them, and they block each other.
- Whoever sits in a vehicle is not hit directly and dies with it when it is destroyed. Destroyed vehicles return to base after 22 s, abandoned ones after 40 s.

## Announcer and rocket jump
- An announcer with calls of its own (no lines from other games): kills within 4 s of each other – 2 "DOPPEL-KILL", 3 "DREIFACH-KILL", 4 "V-V-VIERKANT!", from 5 "K-K-K-KANTENGEWITTER!". Streaks without dying – 5 "HEISSGELAUFEN", 8 "FLÄCHENBRAND", 12 "UNAUFHALTSAM", 16 "KANTENLEGENDE". For your own success: huge letters with a hard shadow that zoom in and shake, a synthetic fanfare (one more note per level) and a very deep voice through the browser's speech synthesis. Every browser keeps count for everybody: triple kills and streaks of the others appear as announcements, as does "X beendet die Serie von Y".
- Every explosion pushes the own player away (15 m/s times proximity, only with a clear view of the explosion). Your own explosions hurt with only 30 %: a rocket at your feet plus a jump carries you a good 6 m up and costs about 30 health.

## Game modes

- **Free-for-all**, **team deathmatch** (Koralle against Mint, no friendly fire, team colours, team mates visible through walls and always on the radar), **conquest** (hold three points A/B/C, one counter per second and point, goal 400) and **Einsatz** (two teams, rounds of 2:30 without respawn, always Taktik rules, first to five rounds wins; the fallen watch a team mate, the map is repaired between rounds).

## Bots (up to seven, levels off/easy/normal/hard)

- View cone, bursts with aiming error, rockets against tanks.
- Routes: A* on a 1 m grid. Squares next to a wall cost more, so a route runs down the middle of an alley and takes corners wide; steep ground costs more outdoors. The finished route is straightened: every stretch that can be walked in a straight line (the line plus a shoulder's width on both sides stays on free squares) becomes one leg. While walking, a bot skips ahead as soon as the corner after next is directly reachable.
- Purpose instead of wandering: bots head for the fighting (roughly towards an enemy), for conquest points, for a loot box when hurt; allies in the story stay near the humans. If an enemy slips out of sight, the bot goes to where it last saw them; gunfire within earshot and shots from an unseen attacker draw it there.
- In close combat bots circle the enemy but never into a wall. Badly hurt, they break off, run out of sight and come back healed, shooting over the shoulder.
- Bots keep a little distance from each other. Stuck: hop first, then plan another way to the same goal, then give the place up.

## Story mode "Operation Kantenbruch" (solo or co-op)
- A story of its own: with the "rounding act" the Quadra AG grinds all the corners off the city of Kantenburg; the silent hero joins the "Freie Kanten" (radio operator Mira, demolition expert Opa Zinnober) and defeats, one after the other, Kantenkarl (who changes sides), Würfelwanda, Polyphil and Direktor Quader. Tone: a tongue-in-cheek action film.
- 12 missions in 4 chapters (Unterstadt, Hafen, Hochland, Quadra-Turm), each on a fixed map (fixed seed) with its own goal, time limit, limited lives and rising bot strength; laid out for about three hours in total. Goal types: eliminate (a number), conquer (hold the three points until the counter is full), boss fight (a boss with 600–1600 health, a bigger figure and more damage; the guard keeps coming until the reserve is empty; the final boss gets angry at half health), collect (data cores, always one on the map, beam of light and a direction arrow with distance), hold out (until the clock runs down), destroy (enemy vehicles outdoors).
- Technically a round in team mode – players and allies are team 0, Quadra team 1. The bots play the parts (names, looks, boss values per mission) and get their own back afterwards. Only the rank and file wear the team colour. A goal line with progress, hearts for the lives and a boss bar under the clock.
- Cutscenes before and after every mission in the game's graphics: black bars, the speakers stand as figures on the most open spot near the player (never in a wall: a speaker without room comes closer), the camera cuts from face to face (from the side with more room, slowly moving in); radio messages and the narrator show a circling flight over the map; title cards for chapter, objective and credits. Text is typed with beeps. Space/click: finish the line or go on, Esc: skip.
- **Co-op:** "Koop-Raum eröffnen" on the story page opens a room for the next mission; friends join with the room code like any other room. A lobby shows who is there; anybody can start. All humans fight for the Freie Kanten. The host works out the mission for the head count: each comrade replaces one allied bot, brings one more shared life, draws one more enemy, makes the bots slightly stronger, raises a kill goal by half and a boss's health by 60 %. Lives are a shared pool; any human's death costs one. The host keeps count (kills, cores, wrecks, lives, reserve, outcome, core position) and sends it with every snapshot; data cores can be picked up by any human. Everybody plays the cutscenes locally with themselves as the hero; when the host is through with the briefing, the others' briefing ends too. Everybody gets the mission credited in their own browser. On the result page anybody can go on to the next mission; the host can also start any mission from the story page. Session settings (mode, map vote, bots, rules, team switch) are disabled in a story room, and the arena keeps the size the mission was made for.
- Menu tab "Story": progress, a big button to continue, the co-op button, difficulty (easy/normal/hard), a mission list per chapter with best time; what has not been reached yet is locked. A result page after every mission (time, kills, deaths, lives, accuracy) with "Nächste Mission" or "Nochmal versuchen". Progress lives in the browser (`localStorage`). Texts and mission data are in `src/story.js`.

## Telling teams apart and balancing them
- In team modes the whole character including hat and cape is strongly dyed in the team colour and glows slightly in it. An arrow in the team colour floats above team mates and, like their name tag, is visible through walls; enemies have none.
- Teams are balanced in number: newcomers join the smaller team, bots fill up. If that is not enough (somebody leaves, bots are off) and the difference is greater than one, the player of the bigger team with the fewest points changes sides, with an announcement. A voluntary switch is only possible if the teams stay balanced afterwards.

## Multiplayer

- Creating a room yields a four-character code and an invitation link; up to eight players, bots fill up.
- One browser is the "host" and simulates bots, health, points and the clock; every browser simulates its own character and reports its hits. When the host leaves, the longest-serving player takes over automatically and the round continues.
- Other players are blended between two received states with a slight delay.
- **Lobby** before the first round with a player list; anybody can start. Team switch by button, map vote for the next round (any of the five maps; the one with the most votes wins), bots and mode switchable for everybody in the room, text chat with Enter.

## Interface

- A full-screen main menu, left-aligned as in old games: the logo on top (an orange corner as the mark, the lettering next to it), below it on the left a vertical navigation of big entries with a subline (Spielen, Story, Spind, Profil, Optionen, Steuerung); the selected entry is orange, moves to the right and has a blinking arrow; arrow keys up/down switch with a beep. The current page to the right of it, the map keeps flying by in the background (darkened strongly on the left, hardly on the right). A ticker with changing tips at the foot. Below 900 px width the navigation lies as a row on top.
- Page **Steuerung**: every action (move, jump, crouch, vehicle, reload, grenades, bandage, scoreboard, chat) shows its key as a button; click, press the new key. If the key is taken the two actions swap; Esc cancels; a button restores the defaults. Stored in the browser. Arrow keys and left Shift always work in addition.
- Page **Spielen**: on the left the card "Dein Kämpfer" with your own rotating character, name field and "Outfit ändern"; on the right "Solo spielen", "Raum erstellen / Code + Beitreten" and a pointer to the story with the next step. The game settings (mode, map, rules, bots) are folded into one line that names the current choice and unfold on click. **Spind** (character, hat, cape with preview – the same canvas moves between the pages), **Profil** (level, talents, legendary items; the navigation shows the level and "neu" for free talent points), **Optionen** (mouse, field of view, volume; graphics: picture style, resolution, frame rate, shadows, effects), When the situation changes (pause, lobby, end of round) the menu jumps to "Spielen".
- In the game (Esc) "Spielen" shows instead: room code with invitation link next to "Weiter", switch team and leave the round; below it, under Taktik, the card "Ausrüstung" (primary weapon, secondary weapon, item, valid from the next spawn) and the card "Runde" (mode, map vote, rules, bots – for everybody in the room).
- HUD: radar (enemies appear when they are near or shooting), clock with score comparison, kill feed, health and ammunition display, reload ring, damage numbers, hit direction arrows that turn with you, kill banner with streaks, announcements, vehicle display, death screen with a respawn bar.
- Sound: spatial (HRTF) for footsteps, shots and explosions of others, a limiter on the output.

## Graphics

Style: deliberately angular, everything made of boxes, but with proper light. A filmic tone curve; the sky is used as ambient light and reflection for all surfaces. Surfaces get their relief from the normal map, roughness and dark joints from the third texture, and a shadow at the foot of every wall; the textures are applied in world space so they never distort; in rain the ground is wet and shiny. A sky with drifting clouds, sun and stars. Characters: legs swing with the speed, the body bobs, both arms hold the weapon, which always points in the view direction; capes sway. Looking up and down is transmitted too: torso, head and weapon tilt along, bots look at their target. Tracers and muzzle flashes of other fighters start at the muzzle of their character, not at the head. Your own weapon with hands and sleeves, metal reflects the sky.

Effects: bloom (subtle, only around really bright things), colour fringes and a red cast when hit, desaturation in death, a shock wave for explosions, sun rays, starry sky, rim light on characters, bullet holes and scorch marks, shell casings, muzzle flash with a glow of light, debris and dust on destruction, weather (not under roofs), ground fog, lanterns and lit windows, characters dissolving into cubes on death, hit flashes, puddles on rain maps. No motion blur and no depth of field.

Draw blocks of the same kind as instances so the number of draw calls stays low despite several hundred parts.

Picture style "Retro 90er" (default; switchable to "Modern" in the settings, remembered): the game is rendered only 480 lines high and enlarged to the screen with hard pixels, without anti-aliasing; textures show hard texels up close. A final filter reduces the picture to 32 levels per colour channel ("high colour") with an ordered dither pattern. No CRT scanlines. The same filter provides the pixel effects: on spawning the picture assembles itself from coarse blocks within 0.45 s, in death it falls apart into blocks, every explosion nearby makes it coarse for a moment; when hit and at low health (then pulsing) red pixels eat their way in from the edge in a grid pattern. HUD bars consist of single blocks. Menu and HUD switch to the terminal pixel font VT323 (local via `@fontsource`), without italics, with hard 3D edges on cards and buttons instead of cut corners and blur, titles with a stepped hard shadow, the subtitle "wie auf der LAN-Party 1998" with a blinking cursor. The "Auflösung" setting scales down further here too (50 % = 240 lines).

Economy: as few draw calls as possible. Every character consists of six rigid meshes plus one each for weapon, hat and cape, with geometry shared between equal figures; loot boxes and the fixed parts of the vehicles are one mesh each with per-vertex colours. Characters outside the view are neither animated nor drawn, those further than 30 m away are only moved every other frame; The shadow map is renewed every other frame. The frame rate is limited to 60 frames per second (switchable to "Unbegrenzt" in the settings), behind the menu to 30. Without speed blur the final filter reads only three instead of 18 pixels; on dense screens (from 1.5 times pixel density) two-fold instead of four-fold anti-aliasing suffices.

## Approach

Build step by step and keep a runnable state after every step: first solo play against bots, then multiplayer with host hand-over, then maps, effects, vehicles and modes. Measure before you optimise. Say honestly what you could only test automatically and not "by hand".
