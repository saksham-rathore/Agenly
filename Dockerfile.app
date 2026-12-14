FROM node:24-alpine
RUN apk add --no-cache git
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
RUN pnpm prisma:generate && pnpm build
CMD ["node", "dist/api/server.js"]
