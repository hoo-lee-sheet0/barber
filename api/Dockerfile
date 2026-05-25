FROM node:20-alpine

WORKDIR /app

RUN apk add --no-cache bash

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

# Roda como root para ter acesso ao Docker Socket
# USER node

EXPOSE 3001
CMD ["node", "src/server.js"]
