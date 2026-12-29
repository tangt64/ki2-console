# Independent console stability check

Use a disposable, single-node kind cluster with a dedicated kubeconfig. Keep other load tests off the host. A separate cluster isolates Kubernetes objects, but it still shares the host's physical memory and CPU. Reserve host capacity and check disk and memory pressure before starting.

Install the chart as release `ki2` in namespace `fresh` with a persistent authentication volume, one console replica, local bootstrap and `auth.publicOrigin=http://127.0.0.1:18977`. Use a freshly initialized admin and a local account named `b7reader` without account administration access. Set a different loopback port in both the origin and `--port` if needed.

The chart defaults to 100m CPU and 128Mi memory requests for each standalone console. For a reserved test profile use the following Helm overrides and check the actual Pod QoS. Size production resources independently.

```yaml
auth:
  resources:
    requests: {cpu: "1", memory: 512Mi}
    limits: {cpu: "1", memory: 512Mi}
```

Prepare a private directory outside the repository (mode 0700), containing two files:

- `credentials.json` (mode 0600) maps `admin` and `b7reader` to their disposable passwords. Never commit or include this file in reports.
- `pinned.json` maps `uid` to the approved Pod UID, `image` to the console container's exact imageID, and `pvc` to the UID of the ki2-web-auth claim. Verify the image against the build before pinning.

With a dedicated kind context, run the following in a supervised process with automatic restart disabled. The optional Linux `--cgroup` path must point at the kind node's cgroup v2 directory to collect pressure and OOM counters.

```sh
python3 tools/standalone_soak.py --context kind-lab --state "$HOME/ki2-lab" --once
python3 tools/standalone_soak.py --context kind-lab --state "$HOME/ki2-lab"
```

The second invocation exclusively creates `soak.jsonl`. Require exit 0, indices 0–1440, at least 86,400 seconds, 45–90 seconds between samples, unchanged identity, readiness, zero errors and zero restarts. A restart remains a failure in every subsequent record. For the same ready Pod, HTTP probes continue to distinguish persistent restart counts from new outages. A changed identity stops login attempts. Inspect `stage`, `faults`, `termination` and optional host metrics before discarding the cluster. Exit 137 alone does not establish an OOM kill. Preserve the report, then remove the disposable credentials and cluster.
