# Use official Node.js image
FROM node:18

# Create app directory inside container
WORKDIR /app

# Copy package files first (for caching)
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy all project files
COPY . .

# Expose backend port (your server runs on 3500)
EXPOSE 3500

# Start the server
CMD ["node", "server.js"]
