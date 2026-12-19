import { Elysia } from 'elysia';
import {
  emptyResponse,
  notFoundResponse,
  serveFetch,
  summaryResponse,
} from './shared';

const app = new Elysia()
  .get('/summary', () => summaryResponse())
  .get('/empty', () => emptyResponse())
  .all('*', () => notFoundResponse());

serveFetch(app.fetch);
