# Stage 1: Build the React application
FROM node:22.22-alpine AS build

ARG VITE_API_URL
ARG VITE_API_BASE_URL
ARG VITE_RESEARCH_WORKBENCH_ENABLED=false
ARG VITE_RESEARCH_REPORT_MODES_ENABLED=false

ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
ENV VITE_RESEARCH_WORKBENCH_ENABLED=${VITE_RESEARCH_WORKBENCH_ENABLED}
ENV VITE_RESEARCH_REPORT_MODES_ENABLED=${VITE_RESEARCH_REPORT_MODES_ENABLED}

WORKDIR /app

# Install dependencies based on preferred package manager
COPY package.json package-lock.json* ./
RUN npm ci

COPY . .

RUN npm run build

# Stage 2: Serve the application via Nginx
FROM nginx:alpine

# Copy the build output to replace the default nginx contents
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
