import { loadConfig } from './config.js';
import { createGatewayApp } from './server.js';

const { app } = createGatewayApp(loadConfig());

export default app;
