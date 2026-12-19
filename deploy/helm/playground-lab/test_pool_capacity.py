import os
import unittest
from unittest.mock import patch
import pool_capacity as pool


def worker(name):
    return dict(metadata=dict(name=name,labels={'ki2.io/pool':'playground'}),
                spec={'taints':[dict(key='ki2.io/pool',value='playground',effect='NoSchedule')]},
                status=dict(conditions=[dict(type=k,status='True' if k=='Ready' else 'False')
                    for k in ('Ready','PIDPressure','MemoryPressure','DiskPressure')],
                    allocatable=dict(cpu='8',memory='23Gi',pods='110')))


class PoolTests(unittest.TestCase):
    def test_capacity(self):
        with patch.dict(os.environ,{},clear=True):
            self.assertEqual(pool.capacity(),2)
            os.environ['KI2_LAB_CAPACITY']='10'
            with self.assertRaises(ValueError):pool.capacity()
            os.environ['KI2_RUN']='/test'
            self.assertEqual(pool.capacity(),10)
            for bad in ['11','50','1','0','-5','a']:
                os.environ['KI2_LAB_CAPACITY']=bad
                with self.assertRaises(ValueError):pool.capacity()

    def test_legacy(self):
        with patch.dict(os.environ,{'KI2_VERIFY_NODE':'a'},clear=True):
            w=worker('a')
            w['status']['allocatable'].update(cpu='4',memory='3640292Ki')
            self.assertEqual(pool.validate([w],2),2)
            with self.assertRaises(PermissionError):pool.validate([w],3)
            with self.assertRaises(PermissionError):pool.validate([worker('b')],2)

    def test_multi(self):
        nodes=[worker(n) for n in 'abc']
        for w in nodes:
            w['status']['allocatable'].update(cpu='4',memory='7600Mi')
        nodes[0]['status']['allocatable']['memory']='3640292Ki'
        with patch.dict(os.environ,{'KI2_VERIFY_NODES':'a,b,c'},clear=True):
            self.assertEqual(pool.validate(nodes,10),10)
            with self.assertRaises(PermissionError):pool.validate(nodes[:-1],10)
            nodes[-1]['status']['conditions'][1]['status']='True'
            with self.assertRaises(PermissionError):pool.validate(nodes,10)
            nodes[-1]['spec']['taints']=[]
            with self.assertRaises(PermissionError):pool.validate(nodes,2)
            nodes[-1]=worker('c')
            nodes[-1]['metadata']['labels']['node-role.kubernetes.io/control-plane']=''
            with self.assertRaises(PermissionError):pool.validate(nodes,2)

    def test_pressure_and_cordon(self):
        w=worker('a')
        w['spec']['unschedulable']=True
        self.assertEqual(pool.slots(w),0)
        for k in range(4):
            w=worker('a')
            w['status']['conditions'][k]['status']='Unknown'
            self.assertEqual(pool.slots(w),0)
