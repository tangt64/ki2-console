# KI² Console

**English** · [한국어](README.ko.md)

**Kubernetes Made Simple** · Explore a cluster, deploy workloads, and troubleshoot problems from your browser.

[Take the tour](https://play-ki2.dustbox.kr/console/) · [Start a 60-minute lab](https://play-ki2.dustbox.kr/) · [Install with Helm](INSTALL.md) · [Release notes](docs/releases/README.md)

[![KI² Console overview and resource topology](docs/images/ki2-playground.gif)](https://play-ki2.dustbox.kr/)

This 14-second preview shows the dashboard, resource topology, dark mode, and built-in guide in the beta.5 demo.

## Choose where to start

| Goal | First steps |
| --- | --- |
| Explore the interface | Open the [read-only tour](https://play-ki2.dustbox.kr/console/). Follow a Service to its backing Pods using sample data. |
| Run a real Pod | Request an invitation on the [Playground](https://play-ki2.dustbox.kr/). Once approved, enter the single-use code within 15 minutes. Start a lab, create a Pod, and inspect its logs. End the lab when you finish. |
| Use your own cluster | Follow the [standalone installation guide](INSTALL.md) to deploy the console with Helm and set up an administrator account. |

The hosted **Playground v2.0** supports 10 simultaneous labs. When all slots are in use, keep the waiting page open to enter automatically. Each lab lasts up to 60 minutes. Save any manifests you want to keep before the lab ends. Lab resources are temporary.

The standalone release documented here is **[v0.2.0-beta.7](docs/releases/v0.2.0-beta.7.md)**. It includes local accounts and user management. The hosted Playground has its own release cycle and access limits.

[Playground configuration](deploy/helm/playground-lab/README.md) · [Changelog](CHANGELOG.md) · [Longer walkthrough](https://tangt64.github.io/ki2-console/) · [Download the GIF](docs/images/ki2-playground.gif)

## What you can do

| Area | Capabilities |
| --- | --- |
| Resource management | List, create, edit, and delete 18 Kubernetes resource types. |
| API discovery | Browse resources by API group and version. Manage custom resources and CRDs. |
| YAML Studio | Generate or edit YAML, validate it on the server, review the diff, and verify a server-side apply. |
| Workloads | Stream Pod logs, open a web terminal, and restart, scale, or roll back a Deployment. |
| Helm | Install charts, inspect release history, upgrade, roll back, and uninstall. |
| Overview and topology | Switch clusters and namespaces, trace resource relationships, and inspect Service backends. Hubble adds forwarded and dropped flows. |
| Monitoring and troubleshooting | Review CPU and memory usage, warning events, and rule-based diagnostics. Connect an optional language model for questions. |
| Tasks and notifications | Follow background Helm installs and upgrades, stream progress logs, and review history by user and cluster. |
| Marketplace | Review installation plans for Metrics Server, Flux, Tekton, Gitea, and Zot. Skip components already installed. |
| Security | Find Pods using an image, review CVEs and software bills of materials (SBOMs), and print reports. |
| CI/CD and virtual machines | Configure Tekton steps, inspect Flux resources, and manage KubeVirt virtual machines. |
| Audit log | Check which resource an operation targeted and how the request ended. |

Kubernetes RBAC determines which actions are available. The training role starts with read-only access. Before requesting a deletion, the console shows the target and permissions and asks for confirmation.

CPU and memory charts require Metrics Server. Traffic flows, virtual machines, and CI/CD rely on their respective components and APIs. Security reports require a source of scan results.

Background Helm operations continue after you close the browser. If the server process stops, check the release state before retrying.

## Install the standalone console

Start with the [installation guide](INSTALL.md) and its [Pod read-access example](INSTALL.md#인증-방식과-자원-권한). The detailed installation guide is in Korean. Choose **one** of the two login options below.

### Option 1 · Bootstrap an administrator

Set `auth.bootstrap.enabled=true` and configure `auth.publicOrigin`. The setup token expires after 30 minutes by default, with a maximum lifetime of one hour. Retrieve it from the console Pod after the first start.

```sh
kubectl -n <namespace> exec deployment/<release>-web -- /usr/local/bin/ki2-api setup-token
```

On the login page, open **Initial administrator setup** (관리자 초기 설정), enter the token, and choose a password. Sign in as `admin`. The console saves setup state on a PVC and removes the consumed token. Restarting a Pod does not issue another token.

The chart retains its state PVC after uninstall. To reuse a claim, set `auth.bootstrap.existingClaim`. Restrict access to that volume and Pod exec to the installation team.

### Option 2 · Use an existing Secret

Create a Secret in the release namespace with string keys `username` and `passwordHash`. Use a bcrypt cost of 10–14. Reference the Secret and set the public HTTPS origin in your Helm values. For local port-forward testing, you can use an HTTP origin on `127.0.0.1`.

```yaml
auth:
  existingSecret: ki2-console-login
  publicOrigin: https://console.example.com
  serviceAccountName: ki2-console-access
```

Create the named ServiceAccount in the same namespace and grant it the required Kubernetes permissions. If you omit its name, the chart creates a ServiceAccount with no additional permissions. Restart the console Deployment after replacing the Secret so it reads the new hash.

## Accounts and access

Open **Cluster operations → User management** to create users and groups. Administrators manage console settings and use the target cluster’s service account for Kubernetes operations. Regular users receive permissions through Kubernetes RBAC.

1. Copy the exact user and group identifiers from User management.
2. Grant the target service account the `impersonate` verb on core API resources `users` and `groups`. Limit each grant to the required `resourceNames`. Include new group identifiers as you add them.
3. Use RoleBindings or ClusterRoleBindings to connect each identity to a role. Sign in again after membership changes and check effective permissions for each operation.
4. Remove obsolete bindings after deleting an account. Recreating the same username produces a new identifier.

**Sessions and MFA.** Open **Cluster operations → Effective permissions and sessions** to check access, end sessions, or enroll an authenticator. Administrators can also review login policy and recent audit events. Sessions live in process memory. The chart runs a single replica even with PostgreSQL. Sign in again after Pod replacement.

TOTP uses SHA-1, six digits, and a 30-second interval. Store the one-time recovery code separately and use the next authenticator code to sign in. Manage external authentication policies at the identity provider.

**Storage.** SQLite is the default. A writable PVC is required even with an existing Secret. When running directly, set `KI2_AUTH_DB_DIR` separately from the Secret path. Back up the database, setup files, and encryption key together. Preserve the existing `factor.key` from the PVC when migrating to a separate key to keep enrolled authenticators working.

**Additional clusters.** Map cluster names to Secrets under `auth.clusters`. Each Secret needs `server` (an HTTPS origin), `ca.crt`, and `token`. The name `primary` is reserved. Operators rotate tokens and renew CAs. Restart the console after a CA change.

### Optional integrations

Merge only the settings you need into your existing `auth` section. Store credentials in Kubernetes Secrets and reference them by name.

```yaml
auth:
  postgresSecret: ki2-database
  providersSecret: ki2-identity
  totpKeySecret: ki2-factor-key
  clusters:
    lab: ki2-lab-connection
```

| Setting | Secret key | Contents |
| --- | --- | --- |
| `postgresSecret` | `url` | Dedicated database URL. Remote connections require `sslmode=verify-full`. For a private CA, include the certificate in this Secret and set `sslrootcert=/ki2-postgressecret/ca.crt`. |
| `providersSecret` | `providers.json` | OIDC or LDAPS configuration. For a private CA in this Secret, set `CAFile` to `/ki2-providerssecret/ca.crt`. |
| `totpKeySecret` | `key` | Raw 32-byte decryption key. |

```json
{
  "Issuer": "https://identity.example.org",
  "ClientID": "ki2-console",
  "ClientSecret": "<OIDC client secret>",
  "LDAPURL": "ldaps://ldap.example.org:636",
  "LDAPBaseDN": "ou=people,dc=example,dc=org"
}
```

Register the OIDC callback at `/oidc/callback` under `auth.publicOrigin`. LDAP requires direct bind by `uid` and access to the user's own `entryUUID`. On first login, the console creates a regular account using the provider’s unique identifier. To revoke access, lock the account and disable access at the provider. Deletion alone allows a new account on the next login.

The PostgreSQL user must be able to create tables and indexes in a dedicated database. Switching databases does not migrate SQLite accounts, permission identifiers, or MFA enrollment. Test migration and recovery before changing production storage.

## Run from source

The standalone image runs without Node.js. For a Linux source build, run `npm ci --ignore-scripts` in the repository root to prepare xterm assets. Start the Go server with `go run ./cmd/api` or `npm start`. This release uses Go 1.26 and the Helm 4.2.0 SDK.

When using an authentication proxy, set `KI2_API` to a trusted Kubernetes API endpoint and have the proxy forward a token for each user.

### Legacy local demo

Use Node.js 22 or later.

```sh
npm ci --ignore-scripts
npm run demo
```

Open the [local demo](http://127.0.0.1:8080), select a sample account, and enter the demo verification code `123456`. The password is filled in automatically. For offline viewing, keep the `web` directory alongside the [prototype](prototype/index.html). Use sample data only. Never enter real passwords, tokens, or kubeconfig files.

## Project resources

[Roadmap](ROADMAP.md) · [Contributing](CONTRIBUTING.md) · [Testing](docs/testing.md) · [Security policy](SECURITY.md) · [Publishing checklist](docs/publishing.md)

Original project code is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for third-party components and licenses.
