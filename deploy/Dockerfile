# One container with the app and the connector gateway, for a private installation.
#   docker build -f deploy/Dockerfile -t application-dna .
#   docker run -p 8790:8790 --env-file gateway.env application-dna
# gateway.env holds the settings listed in gateway/README.md. Set ALLOWED_ORIGINS to the address people open.
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8790 APP_DIR=/app/dist
COPY --from=build /src/dist ./dist
COPY gateway/worker.js gateway/server.mjs ./gateway/
# package.json marks the files as ES modules. The gateway itself has no dependencies.
RUN echo '{"type":"module"}' > package.json
USER node
EXPOSE 8790
CMD ["node", "gateway/server.mjs"]
