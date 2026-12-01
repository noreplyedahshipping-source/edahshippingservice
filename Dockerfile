FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY data/funds.js ./data/funds.js
COPY assets/admin-logo.png ./assets/admin-logo.png
COPY server.js ./server.js

EXPOSE 8080
CMD ["npm", "start"]
