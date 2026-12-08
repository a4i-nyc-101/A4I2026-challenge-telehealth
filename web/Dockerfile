FROM node:22-slim

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0

WORKDIR /app

COPY package.json openapi.yaml ./
COPY src ./src
COPY public ./public

# Run as non-root user for Cloud Run security best practices
USER node

EXPOSE 8080

CMD ["node", "src/server.mjs"]
