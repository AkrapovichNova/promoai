import { loadConfig } from '../config';
import { createDb } from './client';

const config = loadConfig();
const handle = await createDb(config);
console.log(`Migrations applied (${handle.driver})`);
await handle.close();
