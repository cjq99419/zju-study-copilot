# syntax=docker/dockerfile:1
#
# 求是学伴（ZJU Study Copilot）—— 本地优先，零 npm 依赖。
# 镜像里只装 Node 22 运行时 + Python3（PDF/PPTX 文本抽取），不装任何 Node 包。
#
#   docker build -t zju-study-copilot .
#   docker run --rm -p 127.0.0.1:4176:4176 -v "$PWD/data:/data" zju-study-copilot
#

# ---------------------------------------------------------------------------
# 阶段 1：收集应用源码。
# 单独一层 COPY + 清理，保证 data/（SQLite、vault.key、vault.enc、下载的课件）
# 永远不会进入最终镜像，避免把本机凭证或课程原始文件打包进去。
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS source
WORKDIR /src
COPY . .
RUN rm -rf /src/data /src/.data /src/node_modules /src/.git /src/.env /src/.env.local

# ---------------------------------------------------------------------------
# 阶段 2：运行时。
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim

LABEL org.opencontainers.image.title="ZJU Study Copilot" \
      org.opencontainers.image.description="Local-first personal AI study workspace for ZJU students" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4176 \
    ZSC_DATA_DIR=/data \
    ZSC_PYTHON=python3

# PDF 文本抽取需要 python3；OCR（tesseract-ocr / poppler-utils）体积较大，
# 默认不安装，需要扫描件 OCR 时自行取消注释。
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends python3 ca-certificates; \
    apt-get install -y --no-install-recommends python3-pypdf \
      || apt-get install -y --no-install-recommends python3-pypdf2 \
      || true; \
    # apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-chi-sim poppler-utils; \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=source --chown=node:node /src /app

# 数据目录由 node 用户持有，命名卷/绑定挂载首次创建时也能直接写。
RUN mkdir -p /data && chown -R node:node /data

USER node
VOLUME ["/data"]
EXPOSE 4176

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4176)+'/').then(()=>process.exit(0)).catch(()=>process.exit(1))"

CMD ["node", "server/index.mjs"]
