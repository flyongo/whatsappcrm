FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV WA_BRIDGE_CLOUD=true
COPY package.json ./
RUN npm install --omit=dev
COPY server.mjs ./
EXPOSE 3101
CMD ["node", "server.mjs"]
