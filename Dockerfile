FROM node:20-alpine
WORKDIR /app
ENV TZ=Asia/Kolkata
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
EXPOSE 3456
CMD ["npm", "start"]
