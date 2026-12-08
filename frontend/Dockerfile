# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /web
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Vite bakes these values into the JavaScript at build time. All are public values.
ARG VITE_API_URL=http://localhost:8080
ARG VITE_USE_MOCK_DATA=false
ARG VITE_USE_MOCK_ORDERS=false
ARG VITE_USE_MOCK_AUTH=true
ARG VITE_COGNITO_USER_POOL_ID=
ARG VITE_COGNITO_CLIENT_ID=
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /web/dist /usr/share/nginx/html
