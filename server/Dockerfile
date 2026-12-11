FROM node:20-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY server/package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server/src ./src
COPY server/db ./db
COPY index.html ./index.html
COPY public ./public

USER node
EXPOSE 3000
CMD ["node", "src/index.js"]
