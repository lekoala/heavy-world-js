import { createConnection } from 'node:net';

export function rawRequest(socket, port, path) {
  return new Promise((resolvePromise, rejectPromise) => {
    let buffer = Buffer.alloc(0);
    let settled = false;

    function finish(error, value) {
      if (settled) {
        return;
      }
      settled = true;
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
      if (error !== null) {
        rejectPromise(error);
      } else {
        resolvePromise(value);
      }
    }

    function onError(error) {
      finish(error, null);
    }

    function onClose() {
      finish(new Error('connection closed before complete response'), null);
    }

    function onData(chunk) {
      buffer = Buffer.concat([buffer, chunk]);
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) {
        return;
      }
      const header = buffer.subarray(0, headerEnd).toString('latin1');
      const statusMatch = header.match(/^HTTP\/1\.[01] (\d+)/);
      const lengthMatch = header.match(/^content-length:\s*(\d+)$/im);
      if (statusMatch === null || lengthMatch === null) {
        finish(new Error(`unsupported raw response header: ${header.slice(0, 300)}`), null);
        return;
      }
      const bodyLength = Number(lengthMatch[1]);
      const bodyStart = headerEnd + 4;
      if (buffer.length < bodyStart + bodyLength) {
        return;
      }
      const body = buffer.subarray(bodyStart, bodyStart + bodyLength).toString('utf8');
      const trailing = buffer.length - (bodyStart + bodyLength);
      if (trailing !== 0) {
        finish(new Error('unexpected pipelined response bytes'), null);
        return;
      }
      finish(null, {
        status: Number(statusMatch[1]),
        body,
      });
    }

    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
    socket.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: keep-alive\r\n\r\n`);
  });
}

export async function connectRawClient(port) {
  const socket = createConnection({
    host: '127.0.0.1',
    port,
  });
  await new Promise((resolvePromise, rejectPromise) => {
    socket.once('connect', resolvePromise);
    socket.once('error', rejectPromise);
  });
  socket.setNoDelay(true);
  return socket;
}

export async function fetchRawOnce(port, path) {
  const socket = await connectRawClient(port);
  try {
    return await rawRequest(socket, port, path);
  } finally {
    socket.destroy();
  }
}
