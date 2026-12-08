# Zero npm dependencies: node:sqlite ships with Node ≥ 22.13.
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production NODE_NO_WARNINGS=1
COPY package.json ./
COPY src ./src
# Runs as root: Fly volumes mount root-owned, and each Machine is its own microVM.
EXPOSE 8080
CMD ["node", "src/main.js"]
