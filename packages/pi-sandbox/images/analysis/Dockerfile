FROM node:22.21.1-bookworm-slim

# Build-time network only. Created sandboxes always have internet access disabled.
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/analysis
COPY requirements.txt /tmp/requirements.txt
RUN /opt/analysis/bin/pip install --no-cache-dir -r /tmp/requirements.txt \
    && rm /tmp/requirements.txt
ENV PATH="/opt/analysis/bin:${PATH}"
USER node
WORKDIR /tmp
CMD ["sleep", "infinity"]
