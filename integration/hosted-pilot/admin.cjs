'use strict';

const {openStore} = require('./store.cjs');

const [command,value] = process.argv.slice(2);
const data = process.env.IRGE_PILOT_DATA;
if (!data || !['invite','reinvite','revoke-sessions','worker','revoke-worker'].includes(command)) {
  throw Error('Set IRGE_PILOT_DATA and use invite <quota>, reinvite <customer ID>, revoke-sessions <customer ID>, worker or revoke-worker <worker ID>.');
}
const store = openStore(data);
try {
  if (command==='invite') console.log(JSON.stringify(store.addInvite(Number(value ?? 2))));
  if (command==='reinvite' && value) console.log(JSON.stringify(store.addInvite(undefined,value)));
  if (command==='worker') console.log(JSON.stringify(store.addWorker()));
  if (command==='revoke-worker' && value) store.revokeWorker(value);
  if (command==='revoke-sessions' && value) store.revokeCustomerSessions(value);
} finally { store.close(); }
