#!/bin/sh
set -e

# 命名卷/绑定挂载通常由 root 创建，先把数据目录交给 node 用户，再降权运行。
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${DATA_DIR:-/data}"
  chown -R node:node "${DATA_DIR:-/data}"
  exec su-exec node "$@"
fi

exec "$@"
