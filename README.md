# Fuel Tracker

Fuel Tracker is a browser-based fuel log for one or more vehicles. Use it to track how much fuel you buy, what you spend, and how your fuel consumption changes over time.

## Run with Docker

With Docker running, build and start Fuel Tracker from the repository root, where `Dockerfile` is located.

```sh
docker build -t fuel-tracker .
docker run --rm -p 127.0.0.1:8080:80 fuel-tracker
```

Open [http://localhost:8080](http://localhost:8080) in your browser. Press `Ctrl+C` to stop the container. NGINX serves the static app from `frontend/` at the site root. [NGINX Docker image](https://hub.docker.com/_/nginx)

On Windows, run the commands from a Windows terminal or a WSL 2 distribution with Docker Desktop integration enabled. [Docker Desktop WSL 2 setup](https://docs.docker.com/desktop/features/wsl/#enable-docker-in-a-wsl-2-distribution)

## Run without Docker

From the repository root, serve `frontend/` with Python 3.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory frontend
```

Open [http://localhost:8080](http://localhost:8080) in your browser.

## Features

- **Garage** — Add a vehicle, set its default currency, and optionally enter its year and engine or trim. Add a photo to use as the dashboard header. Each vehicle has its own fuel log.
- **Fill-ups** — Choose **Log fuel** to record the date, fuel in litres, and amount paid after discounts. Add trip distance, petrol station, octane, fuel gauge level, discount, and notes. Open a fill-up to edit or delete it.
- **Dashboard** — See fuel spending, volume, distance, average consumption, and cost per 100 km. View monthly fuel price or consumption trends and filter by time period and currency.
- **Fuel history** — Browse each vehicle's fill-ups and sort Date, Station, Fuel, Paid, Distance, or L/100 km in either direction. Each visit starts with the newest dates first.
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

Fuel Tracker stores vehicles, photos, and fill-ups in the browser's IndexedDB. Each browser profile and site address has its own garage. Your phone and desktop therefore have separate garages, even when they open the same site.

To reopen your garage after restarting or rebuilding the container, use the same browser profile and site address, including the protocol, hostname, and port. Clearing the site's browser data removes its saved records and photos.
