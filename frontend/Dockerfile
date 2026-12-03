FROM node:22-alpine AS builder
WORKDIR /app

COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist/user /usr/share/nginx/html
COPY --from=builder /app/dist/staff /usr/share/nginx/html/staff

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
