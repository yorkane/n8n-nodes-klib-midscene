FROM deluxebear/n8n:2.2.6-chs

USER root

# Install build dependencies
RUN apk add --no-cache --virtual .build-deps python3 make g++ gtk+3.0-dev webkit2gtk-4.1-dev libsoup-dev

# Install runtime dependencies for libnut/midscene
RUN apk add --no-cache libx11 libxtst libxrandr libxi git libatomic glib gtk+3.0 webkit2gtk-4.1 libsoup
RUN ln -s /usr/lib/libwebkit2gtk-4.1.so.0 /usr/lib/libwebkit2gtk-4.0.so.37 || true
RUN ln -s /usr/lib/libjavascriptcoregtk-4.1.so.0 /usr/lib/libjavascriptcoregtk-4.0.so.18 || true

# Create directory for the custom node and ensure ownership
# We use a path typically NOT marked as a volume in n8n images to ensure persistence
RUN mkdir -p /home/node/custom-nodes/n8n-nodes-klib-midscene && \
    chown -R node:node /home/node/custom-nodes

# Copy the custom node source code with ownership
COPY --chown=node:node . /home/node/custom-nodes/n8n-nodes-klib-midscene

# Switch to node user for build
USER node
WORKDIR /home/node/custom-nodes/n8n-nodes-klib-midscene

# Install dependencies and build the node
# We must ensure we have permissions. Since we are node user and own the dir, it should be fine.
# Note: apk dependencies are still available to node user for execution.
RUN rm -rf dist && \
    sed -i "s|node_modules/.pnpm/gui@0.15.6/node_modules/gui/gui.node|node_modules/gui/gui.node|g" build.js && \
    NODE_ENV=development npm install --unsafe-perm && \
    npm rebuild gui && \
    npm run build --if-present

# Configure n8n to look for custom nodes here
ENV N8N_CUSTOM_EXTENSIONS=/home/node/custom-nodes

# Switch back to root to cleanup
USER root
RUN apk del .build-deps

# Switch back to node for runtime
USER node
WORKDIR /home/node
