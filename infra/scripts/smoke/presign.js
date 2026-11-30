/* eslint-disable @typescript-eslint/no-require-imports, no-console -- run with
   `node -e` inside a container: CommonJS, and the console is its interface. */
// Prints presigned S3 URLs (AWS Signature V4, query string, path style). smoke.sh
// runs it with `node -e` inside the api container, so the host needs no Node.
//
// Standard input, one value per line: public S3 URL, region, access key id,
// secret key, then one "<METHOD> <bucket>/<key>" per URL wanted. The secret
// arrives this way so it never shows up in a process list.
const { createHash, createHmac } = require('node:crypto');

const [endpoint, region, keyId, secret, ...requests] = require('node:fs')
  .readFileSync(0, 'utf8')
  .split('\n')
  .filter(Boolean);

const hmac = (key, data) => createHmac('sha256', key).update(data).digest();
const encode = (value) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

const { origin, host } = new URL(endpoint);
const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
const day = amzDate.slice(0, 8);
const scope = `${day}/${region}/s3/aws4_request`;
const signingKey = [day, region, 's3', 'aws4_request'].reduce(
  hmac,
  `AWS4${secret}`,
);

for (const request of requests) {
  const [method, path] = request.split(' ');
  const uri = `/${path.split('/').map(encode).join('/')}`;
  const query = Object.entries({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${keyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': '120',
    'X-Amz-SignedHeaders': 'host',
  })
    .map(([name, value]) => `${encode(name)}=${encode(value)}`)
    .join('&');
  const canonical = [
    method,
    uri,
    query,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const toSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    createHash('sha256').update(canonical).digest('hex'),
  ].join('\n');
  const signature = hmac(signingKey, toSign).toString('hex');
  console.log(`${origin}${uri}?${query}&X-Amz-Signature=${signature}`);
}
