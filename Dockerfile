# RehaPiano Web Client Template - Dockerfile
#
# Simple nginx-based container for serving the game as static files.
# No build step required - just copy files and serve.
#
# Build:
#   docker build -t rehapiano-game:local .
#
# Run:
#   docker run -d -p 8080:80 --name my-game rehapiano-game:local
#
# The game will be available at http://localhost:8080

FROM nginx:alpine

# Copy nginx configuration
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Copy application files
COPY index.html /usr/share/nginx/html/
COPY css/ /usr/share/nginx/html/css/
COPY js/ /usr/share/nginx/html/js/
COPY i18n/ /usr/share/nginx/html/i18n/
COPY assets/ /usr/share/nginx/html/assets/

# Create assets directories if they don't exist
RUN mkdir -p /usr/share/nginx/html/assets/images \
    && mkdir -p /usr/share/nginx/html/assets/audio

# Expose port 80
EXPOSE 80

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost/ || exit 1

# Run nginx
CMD ["nginx", "-g", "daemon off;"]
