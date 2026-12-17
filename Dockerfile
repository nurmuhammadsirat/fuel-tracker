FROM node:24-bookworm-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /data && chown node:node /data

COPY backend/ backend/
COPY frontend/ frontend/

ENV FUEL_TRACKER_HOST=0.0.0.0 \
    FUEL_TRACKER_DATA_DIR=/data
EXPOSE 60000
USER node
CMD ["node", "backend/server.js"]
