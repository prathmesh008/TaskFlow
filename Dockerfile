# Stage 1: Build the React Dashboard
FROM node:20-alpine AS frontend-builder
WORKDIR /app
COPY dashboard/package*.json ./
RUN npm install
COPY dashboard/ ./
RUN npm run build

# Stage 2: Build the Node.js API & Engine
FROM node:20-alpine
WORKDIR /usr/src/app

# Install backend dependencies (production only)
COPY package*.json ./
RUN npm ci --only=production

# Copy backend source code logs
COPY src/ ./src/

# Copy built frontend dashboard from stage 1 appropriately so src/server.js can serve it
COPY --from=frontend-builder /app/dist ./dashboard/dist

# Expose API port
EXPOSE 3000

# Specify environments defaults
ENV NODE_ENV=production
ENV PORT=3000

# Boot the API server & Task Workers
CMD ["npm", "start"]
