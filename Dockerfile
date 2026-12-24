FROM node:24-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json vendor.cjs tokens.cjs ./
COPY design/tokens.json design/
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && node vendor.cjs && node tokens.cjs

FROM node:24-alpine AS relay
WORKDIR /app
COPY --from=dependencies /app/node_modules/ws/ node_modules/ws/
COPY rooms.cjs ./
USER node
CMD ["node","rooms.cjs"]

FROM node:24-alpine AS downloads
WORKDIR /app
COPY downloads.cjs ./
RUN mkdir /state && chown node:node /state
USER node
CMD ["node","downloads.cjs"]

FROM node:24-alpine AS catalog
WORKDIR /app
COPY catalog.cjs ./
USER node
CMD ["node","catalog.cjs"]

FROM nginx:alpine AS frontend
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY web/ /usr/share/nginx/html/
COPY --from=dependencies /app/web/ /usr/share/nginx/html/
COPY --chmod=755 configure.sh /docker-entrypoint.d/40-jellybrid.sh
