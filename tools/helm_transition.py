"""Preview, upgrade or roll back a KI² Helm release. Requires an explicit context and revision."""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path


def transition(a):
    scope = ["--kube-context", a.context, "--namespace", a.namespace]
    def helm(*args):
        return subprocess.run(["helm", *scope, *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              check=True, text=True).stdout
    def history():
        rows = json.loads(helm("history", a.release, "-o", "json"))
        if not rows or not all(x["chart"].startswith("ki2-console-") for x in rows):
            raise ValueError("not a KI² Console release")
        return rows

    rows = history()
    current = rows[-1]
    if current["status"]!="deployed" or int(current["revision"])!=a.revision:
        raise ValueError("check the deployed revision and any pending operation")
    print(a.context, a.namespace, a.release, current["chart"], "revision", a.revision)
    if a.rollback:
        target = next((x for x in rows if int(x["revision"])==a.rollback), None)
        if not target or a.rollback>=a.revision or target["status"] not in ("superseded","deployed"):
            raise ValueError("choose a previous successful revision")
        args = ["rollback",a.release,str(a.rollback),"--wait","--timeout","3m"]
        print("rollback to", target["chart"])
        helm(*args,"--dry-run")
    else:
        if not a.chart or not a.values:
            raise ValueError("specify the trusted chart and complete target values")
        chart = str(a.chart.resolve(strict=True))
        values = str(a.values.resolve(strict=True))
        meta = helm("show","chart",chart)
        if not re.search(r"^name: ki2-console$",meta,re.M):
            raise ValueError("unexpected chart")
        print("upgrade to", next(line for line in meta.splitlines() if line.startswith("version:")))
        args = ["upgrade",a.release,chart,"--reset-values","-f",values,"--wait","--timeout","3m"]
        helm(*args,"--dry-run=server","--hide-secret")
        args.append("--rollback-on-failure" if "--rollback-on-failure" in helm("upgrade","--help") else "--atomic")
    if not a.apply:
        print("preview only")
        return
    if history()[-1] != current:
        raise ValueError("release changed during preview")
    helm(*args)
    latest=history()[-1]
    if latest["status"]!="deployed" or int(latest["revision"])!=a.revision+1:
        raise ValueError("inspect rollout and history")
    print(latest["chart"],"deployed revision",latest["revision"])


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    for key in ("context","namespace","release"):
        p.add_argument("--"+key,required=True)
    p.add_argument("--revision",required=True,type=int)
    p.add_argument("--values",type=Path)
    g=p.add_mutually_exclusive_group(required=True)
    g.add_argument("--chart",type=Path)
    g.add_argument("--rollback",type=int)
    p.add_argument("--apply",action="store_true")
    try:
        transition(p.parse_args())
    except subprocess.CalledProcessError as err:
        sys.exit("Helm "+err.cmd[5]+" failed. Inspect release history and cluster events.")
