FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=18789 IRGE_DATA_DIR=/data
RUN mkdir /data && chown node:node /data
COPY server.cjs ./
COPY release ./release
USER node
EXPOSE 18789
CMD ["node", "server.cjs"]
