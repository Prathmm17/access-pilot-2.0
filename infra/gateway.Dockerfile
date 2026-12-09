FROM node:24-alpine
WORKDIR /app/gateway
COPY gateway/package.json gateway/package-lock.json ./
RUN npm ci --omit=dev
COPY gateway/tsconfig.json ./
COPY gateway/src ./src
COPY agent-config /app/agent-config
COPY skills /app/skills
RUN npx tsc
EXPOSE 8080
CMD ["node", "dist/server.js"]
