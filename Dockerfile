# Una sola imagen: compila el front y el back lo entrega junto con /api.
FROM node:26-alpine AS front
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY backend/src ./src
COPY backend/scripts ./scripts
COPY backend/db ./db
COPY backend/iniciar.sh ./
COPY --from=front /app/frontend/dist /app/frontend/dist
USER node
CMD ["sh", "iniciar.sh"]
