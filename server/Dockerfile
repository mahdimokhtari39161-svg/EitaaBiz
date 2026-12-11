FROM node:20-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY server/package.json ./server/package.json
RUN cd server && npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server/src ./server/src
COPY server/db ./server/db
COPY index.html ./index.html

WORKDIR /app/server
USER node
EXPOSE 3000
CMD ["node", "src/index.js"]
