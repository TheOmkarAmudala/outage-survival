# Outage simulator (web)

Autonomous Internet Outage Survival and Network Intelligence Simulator: the network part.
Open `index.html` in any browser. No build step and no server.

- `engine.js`: the simulation. City map (7 areas, 5 core routers, 5 services), three service
  classes, Baseline routing (shortest path, equal sharing, notices cuts after 3 s) and Smart
  routing (critical first, room-aware, up to 3 paths, keeps video under 90% of a link,
  notices cuts in 1 s), chain-reaction failures, seeded scenarios and a headless batch run.
- `app.js`: the page. Two live maps, tap-to-break links and nodes, bandwidth and demand
  sliders, priority per service, replay slider, decision log and the 100-run batch.

Run the engine on its own in Node: `node -e "console.log(require('./engine.js').runHeadless('ring', 7))"`
