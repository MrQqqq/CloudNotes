FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4178 XY_DATA=/app/data
COPY package.json package-lock.json ./
COPY node_modules ./node_modules
COPY dist ./dist
COPY downloads ./downloads
COPY shared ./shared
COPY server ./server
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 4178
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4178/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.mjs"]
