# BattleDeck Arena

Browser-first MVP for a multiplayer sports card battle game. The core match
engine is sport-agnostic, while the shipped starter content module uses curated
WWE-inspired wrestler data.

## What is implemented

- Region-based 1v1 public matchmaking
- Shared match engine with attribute comparison rules
- Tie pot carry-over logic
- Turn-based selection with automatic timeout picks
- Disconnect grace handling and reconnect-ready session flow
- Browser UI for session creation, queueing, and live matches
- Seed WWE roster with reusable attribute metadata
- Node test coverage for engine logic and matchmaking flow

## Run locally

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000) in two browser tabs to play
against yourself.
