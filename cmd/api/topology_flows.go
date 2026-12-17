package main

import "context"

var topologyFlowReader func(context.Context, cluster, string) ([]obj, error)

func (c cluster) topologyFlows(ctx context.Context, namespace string) (int, obj) {
	if !namespaces.MatchString(namespace) {
		return upstream(400)
	}
	if topologyFlowReader == nil {
		return 200, obj{"connected": false, "flows": []obj{}}
	}
	if code := c.allowed(ctx, builtIn("pods"), input{Namespace: namespace}, "list"); code != 200 {
		return upstream(code)
	}
	flows, err := topologyFlowReader(ctx, c, namespace)
	if err != nil {
		return failure(502, "Hubble Relay에서 흐름을 조회하지 못했습니다.")
	}
	if flows == nil {
		return 200, obj{"connected": false, "flows": []obj{}}
	}
	return 200, obj{"connected": true, "flows": flows}
}
