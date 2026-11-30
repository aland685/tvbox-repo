const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;

export function sniffKind(buffer) {
  if (!buffer || buffer.length < 4) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'png';
  if (
    buffer.length >= 12 &&
    buffer.toString('latin1', 0, 4) === 'RIFF' &&
    buffer.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'webp';
  if (buffer.toString('latin1', 0, 3) === 'GIF') return 'gif';
  if (buffer[0] === 0x50 && buffer[1] === 0x4b) return 'zip';
  return null;
}

export async function fetchBuffer(url, options = {}) {
  const {
    headers = {},
    timeoutMs = 20000,
    maxBytes = DEFAULT_MAX_BYTES,
    userAgent = 'tvbox-repo/0.1',
    method = 'GET',
    body,
  } = options;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('请求超时')), timeoutMs);
  try {
    const response = await fetch(url, {
      method,
      body,
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': userAgent,
        Accept: '*/*',
        ...headers,
      },
    });
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new Error(`响应过大（${buffer.length} 字节，上限 ${maxBytes}）`);
    }
    return {
      status: response.status,
      ok: response.ok,
      headers: response.headers,
      contentType: response.headers.get('content-type') || '',
      finalUrl: response.url || url,
      buffer,
      kind: sniffKind(buffer),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchText(url, options = {}) {
  const result = await fetchBuffer(url, options);
  return {
    ...result,
    text: result.buffer.toString('utf8').replace(/^\uFEFF/, ''),
  };
}
