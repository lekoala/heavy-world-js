import {
  emptyResponse,
  notFoundResponse,
  serveFetch,
  summaryResponse,
} from './shared';

function fetchNative(request: Request): Response {
  const url = new URL(request.url);
  if (url.pathname === '/summary') {
    return summaryResponse();
  }
  if (url.pathname === '/empty') {
    return emptyResponse();
  }
  return notFoundResponse();
}

serveFetch(fetchNative);
