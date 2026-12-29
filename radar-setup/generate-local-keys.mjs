// Run on the owner's computer only; keep values out of the repository and chat.
import {generateVAPIDKeys} from 'web-push';
import {randomBytes} from 'node:crypto';
const keys=generateVAPIDKeys();
console.log('RADAR_VAPID_PUBLIC='+keys.publicKey);
console.log('RADAR_VAPID_PRIVATE='+keys.privateKey);
console.log('RADAR_ENCRYPTION_KEY='+randomBytes(32).toString('base64'));
console.log('CRON_SECRET='+randomBytes(32).toString('hex'));
