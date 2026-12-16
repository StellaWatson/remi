# Web version of the VoiceTodo app. Railway builds this with the service
# root set to /mobile. EXPO_PUBLIC_API_URL (the backend's public URL) is baked
# into the bundle at build time, so set it as a service variable before deploying.

FROM node:24-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
ARG EXPO_PUBLIC_API_URL
RUN test -n "$EXPO_PUBLIC_API_URL" || (echo "Set EXPO_PUBLIC_API_URL to the backend URL" && exit 1)
RUN npx expo export --platform web --output-dir dist

FROM nginx:1.29-alpine
# The nginx image fills ${PORT} into this template at startup.
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
ENV PORT=8080
EXPOSE 8080
