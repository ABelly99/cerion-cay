# Cerion Cay

A 3D simulation of an imagined $100 billion resort on Bonds Cay in the Bahamas. It runs in the browser.

**Open it: https://abelly99.github.io/cerion-cay/**

- **Watch:** about 20,000 guests fly in, ride trams, eat, swim and sleep. Click one to follow them.
- **Manage:** set prices, staff, trams and restaurants, buy upgrades, and try not to run out of money.
- **Walk:** explore in first person, ride the trams and take the lift down to the underwater suites.
- **Disasters:** send a hurricane, break the ring line, fill every room or cut the power.

Each figure stands for about eight guests. The simulation's prices, costs and guest behaviour are estimates.

## Run it on your computer

    python3 -m http.server

Then open http://localhost:8000. There is no build step.

## Files

- `sim.js`: the guests, trams, queues, money and disasters. It has no graphics code.
- `resort.js`: the buildings, islands and tram lines, in metres.
- `viewer.js`: the sky, sea, light and camera.
- `app.js`: the page, the four modes and the walking controls.
- `site-data.js` and the `.jpg` files: the real coastline and satellite images.

## Credits

This is a design concept, not a real resort or a real offer.

- Coastline © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
- [Sentinel-2 cloudless](https://s2maps.eu) by EOX IT Services GmbH, containing modified Copernicus Sentinel data 2016, CC BY 4.0.
- [three.js](https://threejs.org), MIT licence.
