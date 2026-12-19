import { Hono } from 'hono';
import {
  emptyResponse,
  notFoundResponse,
  serveFetch,
  summaryResponse,
} from './shared';

const app = new Hono();

app.get('/summary', () => summaryResponse());
app.get('/empty', () => emptyResponse());
app.notFound(() => notFoundResponse());

serveFetch(app.fetch);
