# Smaran: zero-dependency Node app (no npm install step needed).
# NOTE: written without sight of the hackathon's Docker template. If the template
# requires a specific base image, port, user or layout, adapt this file to it.
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8080

WORKDIR /app

# Copy only what the server needs (see .dockerignore)
COPY package.json server.js ./
COPY lib ./lib
COPY public ./public

# Run as the unprivileged "node" user that ships with the image
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
