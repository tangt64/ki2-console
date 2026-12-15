package main

import (
	"context"
	"strings"
	"time"
)

const tkConfig = "/apis/operator.tekton.dev/v1alpha1/tektonconfigs/config"
const tkNS = "/api/v1/namespaces/tekton-operator"
const tkTarget = "/api/v1/namespaces/tekton-pipelines"
const tkService = tkNS + "/services/tekton-operator-webhook"
const tkAdmission = "admissionregistration.k8s.io/v1"

type tkHook struct{ kind, name, path string }

var tkHooks = []tkHook{
	{"mutatingwebhookconfigurations", "webhook.operator.tekton.dev", "/defaulting"},
	{"validatingwebhookconfigurations", "validation.webhook.operator.tekton.dev", "/resource-validation"},
	{"validatingwebhookconfigurations", "config.webhook.operator.tekton.dev", "/config-validation"},
}

func (h tkHook) url() string { return "/apis/" + tkAdmission + "/" + h.kind + "/" + h.name }

type tkCleanup struct {
	client                                         cluster
	namespaceUID, configUID, targetUID, serviceUID string
	hooks                                          map[string]string
}

func tkUID(o obj) string { return str(o, "metadata.uid", "") }
func tkOwned(o obj, kind, name, uid string) bool {
	if uid == "" {
		return false
	}
	for _, v := range array(o, "metadata.ownerReferences") {
		r := object(v)
		if r["kind"] == kind && r["name"] == name && r["uid"] == uid {
			return true
		}
	}
	return false
}
func (h tkHook) matches(o obj, uid string) bool {
	hooks := array(o, "webhooks")
	if len(hooks) != 1 || len(array(o, "metadata.ownerReferences")) != 1 || !tkOwned(o, "Namespace", "tekton-operator", uid) || str(o, "metadata.labels.app", "") != "tekton-operator" || str(o, "metadata.labels.name", "") != "tekton-operator-webhook" {
		return false
	}
	target := object(hooks[0])
	return str(target, "clientConfig.service.namespace", "") == "tekton-operator" && str(target, "clientConfig.service.name", "") == "tekton-operator-webhook" && str(target, "clientConfig.service.path", "") == h.path && field(target, "clientConfig.url") == nil
}
func tkRelease(o obj, b input) bool {
	a := object(field(o, "metadata.annotations"))
	return a["meta.helm.sh/release-name"] == b.Name && a["meta.helm.sh/release-namespace"] == b.Namespace && tkUID(o) != ""
}
func (p *tkCleanup) prepare(ctx context.Context, b input) int {
	c := p.client
	ns, code := c.call(ctx, "GET", tkNS, nil)
	if code != 200 {
		return code
	}
	p.namespaceUID = tkUID(ns)
	svc, code := c.call(ctx, "GET", tkService, nil)
	if code != 200 {
		return code
	}
	if !tkRelease(svc, b) {
		return 409
	}
	p.serviceUID = tkUID(svc)
	conf, code := c.call(ctx, "GET", tkConfig, nil)
	if code == 200 {
		if !tkRelease(conf, b) || str(conf, "spec.targetNamespace", "") != "tekton-pipelines" {
			return 409
		}
		p.configUID = tkUID(conf)
		target, status := c.call(ctx, "GET", tkTarget, nil)
		if status == 200 && tkOwned(target, "TektonConfig", "config", p.configUID) {
			p.targetUID = tkUID(target)
		} else if status != 200 && status != 404 {
			return status
		}
		if status = c.allowed(ctx, resource{ID: "tektonconfigs", Version: "operator.tekton.dev/v1alpha1"}, input{Name: "config"}, "delete"); status != 200 {
			return status
		}
	} else if code != 404 {
		return code
	}
	p.hooks = map[string]string{}
	for _, hook := range tkHooks {
		o, status := c.call(ctx, "GET", hook.url(), nil)
		if status == 404 {
			continue
		}
		if status != 200 {
			return status
		}
		if !hook.matches(o, p.namespaceUID) || tkUID(o) == "" {
			return 409
		}
		if status = c.allowed(ctx, resource{ID: hook.kind, Version: tkAdmission}, input{Name: hook.name}, "delete"); status != 200 {
			return status
		}
		p.hooks[hook.name] = tkUID(o)
	}
	return 200
}

func (p *tkCleanup) wait(ctx context.Context, path, uid string) int {
	for {
		o, status := p.client.call(ctx, "GET", path, nil)
		if status == 404 {
			return 200
		}
		if status != 200 {
			return status
		}
		if tkUID(o) != uid {
			return 409
		}
		select {
		case <-ctx.Done():
			return 504
		case <-time.After(time.Second):
		}
	}
}
func (p *tkCleanup) remove(ctx context.Context, path, uid string, hook *tkHook) int {
	o, status := p.client.call(ctx, "GET", path, nil)
	if status == 404 {
		return 200
	}
	if status != 200 {
		return status
	}
	if uid == "" || tkUID(o) != uid || hook != nil && !hook.matches(o, p.namespaceUID) {
		return 409
	}
	pre := obj{"uid": uid}
	if hook != nil {
		pre["resourceVersion"] = str(o, "metadata.resourceVersion", "")
	}
	_, status = p.client.call(ctx, "DELETE", path, wire(obj{"apiVersion": "v1", "kind": "DeleteOptions", "preconditions": pre}))
	if status != 200 && status != 404 {
		return status
	}
	return p.wait(ctx, path, uid)
}

// The controller must still be running while the config finalizer removes its operands.
func (p *tkCleanup) before(ctx context.Context) int {
	ctx, cancel := context.WithTimeout(ctx, 135*time.Second)
	defer cancel()
	if p.configUID != "" {
		if status := p.remove(ctx, tkConfig, p.configUID, nil); status != 200 {
			return status
		}
	}
	if p.targetUID != "" {
		return p.wait(ctx, tkTarget, p.targetUID)
	}
	return 200
}
func (p *tkCleanup) after(ctx context.Context) int {
	ctx, cancel := context.WithTimeout(ctx, 35*time.Second)
	defer cancel()
	if status := p.wait(ctx, tkService, p.serviceUID); status != 200 {
		return status
	}
	for _, hook := range tkHooks {
		if status := p.remove(ctx, hook.url(), p.hooks[hook.name], &hook); status != 200 {
			return status
		}
	}
	return 200
}
func (p *tkCleanup) note() string {
	lines := []string{"# TektonConfig 정리 후 Operator와 해당 웹훅 삭제"}
	if p.targetUID != "" {
		lines = append(lines, "# TektonConfig 소유 네임스페이스 tekton-pipelines 및 내부 자원이 함께 삭제됩니다.")
	}
	for _, h := range tkHooks {
		if p.hooks[h.name] != "" {
			lines = append(lines, "# "+h.name)
		}
	}
	return strings.Join(lines, "\n") + "\n"
}
