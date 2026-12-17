# Fuel Tracker

Fuel Tracker is a browser-based fuel log for one or more vehicles. Use it to track how much fuel you buy, what you spend, and how your fuel consumption changes over time.

## DISCLAIMER

**THIS IS ENTIRELY VIBE-CODED FOR PERSONAL USE. CODE IS HORRIBLE. DO NOT LOOK.**

## Run with Docker

With Docker running, build and start Fuel Tracker from the repository root, where `Dockerfile` is located.

```sh
docker build -t fuel-tracker .
docker run --rm -p 127.0.0.1:60000:60000 -v fuel-tracker-data:/data fuel-tracker
```

Open [http://localhost:60000](http://localhost:60000) in your browser. Press `Ctrl+C` to stop the container. Express serves the app and the API from the same address. The named volume keeps the SQLite database when the container is replaced.

On Windows, run the commands from a Windows terminal or a WSL 2 distribution with Docker Desktop integration enabled. [Docker Desktop WSL 2 setup](https://docs.docker.com/desktop/features/wsl/#enable-docker-in-a-wsl-2-distribution)

## Run without Docker

With Node.js 24 or newer installed, run these commands from the repository root.

```sh
npm ci
npm start
```

Open [http://localhost:60000](http://localhost:60000) in your browser. Set `FUEL_TRACKER_PORT` to change the port or `FUEL_TRACKER_DATA_DIR` to change the database directory.

## Use it on your phone and desktop

Run one server on a computer on your home network. For Docker, replace the loopback port mapping with `-p <server-lan-ip>:60000:60000`, using the computer's LAN IP address. For a native Node.js run, set `FUEL_TRACKER_HOST` to that IP address when starting the server. Then open `http://<server-lan-ip>:60000` on both devices.

Fuel Tracker provides one shared garage without a sign-in screen. Run it on a trusted private network.

## Install on iPhone

1. Open Fuel Tracker in Safari using the same server address you normally use on your phone.
2. Tap **Share** and choose **Add to Home Screen**.
3. Turn on **Open as Web App** if that option appears, then tap **Add**.

Tap **Fuel Tracker** on your Home Screen to open the app in its own window. Your garage and fill-ups are available whenever the phone can reach the Fuel Tracker server. An HTTPS installation can also show a reconnect screen when the server is unreachable. [Apple’s iPhone installation guide](https://support.apple.com/en-nz/guide/iphone/iphea86e5236/ios)

## Features

- **Garage** — Add a vehicle, set its default currency, and optionally enter its year and engine or trim. Add a photo to use as the dashboard header. Mark a vehicle as the default to select it automatically on any device using the same garage. Each vehicle has its own fuel log.
- **Fill-ups** — Choose **Log fuel** to record the date, fuel in litres, and amount paid after discounts. Add trip distance, petrol station, octane, fuel gauge level, discount, and notes. Open a fill-up to edit or delete it.
- **Dashboard** — See fuel spending, volume, distance, average consumption, and cost per 100 km. View monthly fuel price or consumption trends and filter by time period and currency.
- **Fuel history** — Browse and sort each vehicle’s fill-ups. Light gray cells show calculated values, including running totals through each fill-up date. Running payments are totalled by currency. Open a row for the station and other fill-up details. Each visit starts with the newest dates first.
- **CSV import** — Add multiple fill-ups to the selected vehicle in one upload. On mobile, open **Fuel history** to use **Import CSV**.

## CSV import format

Select a vehicle and choose **Import CSV**. The dialog includes a [blank CSV template](frontend/fill-ups-template.csv). Save the file as UTF-8 with comma-separated fields, one header row, and one fill-up per row. Columns can appear in any order. Omit unused optional columns or leave their cells blank.

| Column | Required | Value |
| --- | --- | --- |
| `date` | Yes | `YYYY-MM-DD`, today or earlier |
| `litres` | Yes | Positive litres, with up to three decimal places |
| `paid` | Yes | Total amount paid after discounts, zero or more |
| `currency` | | A currency code such as `NZD`. Blank uses the vehicle's default |
| `distance` | | Kilometres driven since the previous fill-up |
| `station` | | Petrol station name |
| `octane` | | Fuel grade or octane rating, such as `95` |
| `gauge` | | `Empty`, `1/8`, `1/4`, `3/8`, `1/2`, `5/8`, `3/4`, `7/8`, or `Full` |
| `discount` | | Total amount saved in the entry's currency |
| `reason` | | Discount reason, such as a voucher |
| `notes` | | Any other details |

Use a decimal point for numbers, with currency codes in their own column. Wrap text containing commas, quotation marks, or line breaks in double quotes. Write a double quote inside a quoted value as `""`.

```csv
date,litres,paid,currency,distance,station
2025-07-21,32.450,86.70,NZD,510.2,"Station, Main Road"
```

Fuel Tracker validates the entire file before saving. Each successful import appends its rows, so importing the same file again adds another copy of those fill-ups.

## Where your data lives

The server stores vehicles, compressed photos, and fuel entries in SQLite. The database is `data/fuel-tracker.sqlite` for a native run and `/data/fuel-tracker.sqlite` in Docker. Back up the database and keep using the same volume when replacing the container.

The backend starts with an empty garage. Create your vehicles and upload your saved CSV files to populate it. Open the same server URL on each device to see the shared records.
