import { Provider } from 'oidc-provider'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import https from 'node:https'
import fs from 'node:fs'

// Local integration fixture only. The provider supplies its development login form.
const config = JSON.parse(fs.readFileSync('config.json'))
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const provider = new Provider(config.Issuer, {
  jwks: { keys: [{ ...privateKey.export({ format: 'jwk' }), use: 'sig', alg: 'RS256', kid: 'fixture' }] },
  cookies: { keys: [randomBytes(32).toString('hex')] },
  clients: [{
    client_id: config.ClientID, client_secret: config.ClientSecret,
    redirect_uris: ['https://console.invalid/oidc/callback'],
    grant_types: ['authorization_code'], response_types: ['code']
  }],
  claims: { profile: ['preferred_username'] },
  findAccount: async (_, id) => ({
    accountId: id, claims: async () => ({ sub: id, preferred_username: 'admin' })
  })
})
https.createServer({
  cert: fs.readFileSync('cert.pem'), key: fs.readFileSync('key.pem')
}, provider.callback()).listen(18898, '127.0.0.1')
