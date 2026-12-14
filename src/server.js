import {createApp} from './app.js';
import {createModel} from './model.js';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const secure = process.env.COOKIE_SECURE === 'true';
const invitedEmails = process.env.INVITED_EMAILS?.split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
if (process.env.NODE_ENV === 'production' && (!secure || !invitedEmails?.length)) {
  throw new Error('The online pilot requires COOKIE_SECURE=true and INVITED_EMAILS.');
}
const model = createModel({
  url: process.env.AI_URL,
  model: process.env.AI_MODEL,
  apiKey: process.env.AI_API_KEY
});
const {server} = createApp({
  database: process.env.DATABASE_PATH || './data/loopy.sqlite',
  secure,
  model,
  invitedEmails: invitedEmails || null,
  dailyLimit: Number(process.env.AI_DAILY_LIMIT || 60)
});
server.listen(port, host, () => console.log(`Loopy: http://${host}:${port}`));
