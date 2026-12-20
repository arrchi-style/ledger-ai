// The Vercel function for /api/* (see the rewrites in vercel.json): the NestJS app, built by
// `nx build api` into dist/apps/api/serverless.js before Vercel packs this function.
module.exports = require('../dist/apps/api/serverless.js').handler;
