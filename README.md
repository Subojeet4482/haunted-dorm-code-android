# Haunted Dorm + Multiplayer (Normal mode)
Run: `npm install && npm start` -> open http://localhost:3000 -> lobby -> MULTIPLAYER
Flow: MULTIPLAYER -> Create/Join (4-letter code) -> original Matching screen -> host presses START -> original game scene.
Server (server.js) owns: ghost, bots, doors/beds HP, coins/lightning, turrets, deaths, win/lose. The original scene only renders it.
Your own movement is local (original controls) and validated by the server. Building uses the original menu (bed, door, turret, game console).
Not yet: human demon, other building types (ice, barb, mines...). Deploy: Render Web Service (npm install / node server.js); Vercel has no WebSockets.
Tuning: CFG at top of server.js. Env: GHOST_DMG_MULT (10), GHOST_SPAWN_AT (30), TIME_LIMIT (1500), PORT.
