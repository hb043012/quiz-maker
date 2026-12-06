# 프론트엔드와 백엔드를 한 컨테이너로 배포한다.
# 백엔드(NestJS)가 /api 경로 없이 API를 제공하고, 같은 서버에서 frontend/dist 화면도 제공한다.

FROM node:24-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:24-slim AS backend
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=backend /app/backend/package.json backend/package.json
COPY --from=backend /app/backend/node_modules backend/node_modules
COPY --from=backend /app/backend/dist backend/dist
COPY --from=backend /app/backend/drizzle backend/drizzle
COPY --from=frontend /app/frontend/dist frontend/dist
WORKDIR /app/backend
EXPOSE 3000
# 마이그레이션을 적용한 뒤 서버를 켠다
CMD ["npm", "run", "start:prod"]
