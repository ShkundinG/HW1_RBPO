FROM node:22-alpine@sha256:6a0bf90f61533d4e81c50cde9fef48e29ee57f96ad8c8fe55b1d2dbeb234cb5f AS build
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack pnpm install --frozen-lockfile --ignore-scripts

COPY tsconfig.json ./
COPY src/ ./src/
RUN corepack pnpm build

FROM alpine:3.25@sha256:9a02d613f3a6d99870f9a9dd74a8cd2fe7cd1e61ff8d0b44381464e26b8b8d0d AS runtime
WORKDIR /app

ARG VCS_REF
LABEL org.opencontainers.image.title="Notes Service" \
      org.opencontainers.image.revision="$VCS_REF"

ENV NODE_ENV=production HOST=0.0.0.0 PORT=4300
RUN apk add --no-cache libstdc++=15.2.0-r9 libgcc=15.2.0-r9
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY package.json ./package.json
COPY --from=build /app/dist/src/*.js ./dist/src/

USER 1000:1000
EXPOSE 4300
CMD ["node", "dist/src/main.js"]
