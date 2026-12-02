FROM node:22-alpine AS builder
WORKDIR /workspace

COPY backend/package*.json ./backend/
RUN cd backend && npm ci

COPY frontend/package*.json ./frontend/
RUN cd frontend && npm ci

COPY backend ./backend
RUN cd backend && npm run build

COPY frontend ./frontend
RUN cd frontend && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY backend/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /workspace/backend/dist ./dist
COPY --from=builder /workspace/backend/src/data ./src/data
COPY --from=builder /workspace/backend/seed-assets ./seed-assets
COPY --from=builder /workspace/frontend/dist ./public

RUN mkdir -p /app/uploads/products /app/uploads/receipts

ENV PORT=4000
ENV SERVE_STATIC_DIR=/app/public
ENV UPLOAD_DIR=/app/uploads

EXPOSE 4000
CMD ["node", "dist/index.js"]
