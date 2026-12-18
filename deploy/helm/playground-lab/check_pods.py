"""Optional live checks called by check_full on an isolated kind cluster."""
import base64
import time
import json
import session as lab

def verify(a,b,sa,sb):
    for client in (a,b):
        client('practice',403,op='logs',namespace='other')
        client('practice',403,op='connect',name='lab')
        client('practice',op='create')
    def wait(c):
        for _ in range(45):
            pod=c('practice',op='status')['items'][0]
            if pod['phase']=='Running':return pod['addresses'][0]
            time.sleep(1)
        raise AssertionError('practice Pod did not start')
    ips=[wait(c) for c in (a,b)]
    assert ips[0]!=ips[1]
    for i,c in enumerate((a,b)):
        assert 'ready: practice' in c('practice',op='logs')['text']
        c('practice',op='connect')
        cmd=('echo $((1200+34)); uname -r; grep processes /proc/self/limits; '
             'wget -T2 -qO- http://127.0.0.1:8080; '
             'wget -T2 -O- http://'+ips[1-i]+':8080; echo $((9900+9))\r')
        data=base64.b64encode(cmd.encode()).decode()
        out=b''
        for _ in range(55):
            result=c('practice',op='io',input=data)
            data=''
            out+=base64.b64decode(result['output'])
            if b'9909' in out:break
            time.sleep(.18)
        assert all(x in out for x in (b'1234',b'gvisor',b'Max processes',b'practice\r\n',b'timed out',b'9909')),out[-300:]
    print('two gVisor PTYs, logs and peer isolation passed',flush=True)
    nodes=json.loads(lab.k('get','nodes','-o','json'))['items']
    assert len(nodes)==1
    status=nodes[0]['status']
    ip=next(x['address'] for x in status['addresses'] if x['type']=='InternalIP')
    api=lab.k('get','svc','kubernetes','-n','default','-o','jsonpath={.spec.clusterIP}')
    for addr in (ip+':6443',ip+':'+str(status['daemonEndpoints']['kubeletEndpoint']['Port']),api+':443'):
        probe=lab.run(*sa.pod.cmd,'exec','practice','--','sh','-c',
            'wget -T2 -O- "http://$1/" 2>&1 || true','sh',addr,timeout=10)
        assert 'timed out' in probe,probe[:150]
        print('denied',addr,flush=True)
    # Bounded check above RLIMIT_NPROC; short-lived children exit on their own.
    try:
        lab.run(*sa.pod.cmd,'exec','practice','--','sh','-c',
                'for i in $(seq 1 36);do sleep 3 & done;wait',timeout=12)
    except RuntimeError as e:
        assert 'Resource temporarily unavailable' in str(e),str(e)
    else:raise AssertionError('PID guard inactive')
    assert b('practice',op='status')['items'][0]['phase']=='Running'
    time.sleep(4)
    assert '65532' in lab.run(*sa.pod.cmd,'exec','practice','--','id')
    print('bounded PID refusal and recovery passed',flush=True)
    b('practice',op='delete')
    assert not b('practice',op='status')['items']
    assert a('practice',op='status')['items'][0]['phase']=='Running'
