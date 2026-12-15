"""Evaluate trusted CI policy, never read exception rules from an application checkout."""
import datetime as dt
import json
import sys
from pathlib import Path

def evaluate(report, digest, policy, now):
    if report.get('SchemaVersion') != 2 or not isinstance(report.get('Results'),list):
        raise ValueError('missing scan results')
    levels={'UNKNOWN':0,'LOW':1,'MEDIUM':2,'HIGH':3,'CRITICAL':4}
    threshold=levels[policy.get('threshold','CRITICAL')]
    if policy['mode'] not in ('warn','block'):raise ValueError('invalid mode')
    exceptions=set()
    for rule in policy.get('exceptions',[]):
        if not rule['reason'].strip() or not rule['approver'].strip():raise ValueError('approval required')
        if rule['digest']==digest and dt.datetime.fromisoformat(rule['expires'].replace('Z','+00:00'))>now:
            exceptions.add((rule['id'],rule['package']))
    findings=[]
    for result in report['Results']:
        for v in result.get('Vulnerabilities') or []:
            pair=(v['VulnerabilityID'],v['PkgName'])
            if levels[v['Severity']]>=threshold and pair not in exceptions:findings.append(pair)
    return findings, bool(findings and policy['mode']=='block')

if __name__=='__main__':
    report,subject=map(lambda f:json.loads(Path(f).read_bytes()),sys.argv[1:3])
    policy=json.loads(Path(sys.argv[3]).read_bytes()) if len(sys.argv)>3 else {'mode':'warn'}
    findings,blocked=evaluate(report,subject['digest'],policy,dt.datetime.now(dt.timezone.utc))
    print('Policy',policy['mode'],'findings',len(findings),'blocked',blocked)
    sys.exit(1 if blocked else 0)
