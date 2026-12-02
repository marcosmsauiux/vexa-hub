import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

const secretsFile = String(process.env.VEXA_SECRETS_FILE || '').trim();
if (secretsFile && fs.existsSync(secretsFile)) dotenv.config({ path: secretsFile, override: false });
const appEnv = path.resolve(process.cwd(), '.env');
if (fs.existsSync(appEnv)) dotenv.config({ path: appEnv, override: false });
