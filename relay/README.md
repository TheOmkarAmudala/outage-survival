# Relay

Serves the web simulator and passes messages between it and the Outage Survival app.
Plain Node, no packages.

Run it on a laptop: `node relay/server.js` then open http://localhost:8080.
A phone on the same Wi-Fi can join with `http://<laptop-ip>:8080` as the simulator address.

Host it: `render.yaml` in the repo root sets up a free Render web service that runs it.

Endpoints:
- `POST /api/room` creates a room and returns `{ code }`.
- `POST /api/room/:code/events` the simulator sends an alert or Focus on/off.
- `POST /api/room/:code/phone?since=n` the phone sends `{ down, up, lat, name, focus, active }`
  and gets back `{ events, last }`.
- `GET /api/room/:code/phone` the simulator reads the phone's latest readings.

Rooms live in memory and vanish after 2 hours idle. Free hosting sleeps when unused,
so the first visit can take up to a minute to wake it.
