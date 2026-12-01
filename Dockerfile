FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src/app
COPY data/funds.js ./data/funds.js
COPY server.js ./server.js

EXPOSE 8080
CMD ["npm", "start"]
