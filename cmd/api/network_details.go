package main

import (
	"context"
	"net/url"

	"slices"

	"k8s.io/apimachinery/pkg/util/validation"
)

func networkSummary(row, manifest obj, kind, domain string) {
	namespace := str(manifest, "metadata.namespace", "")
	name := str(manifest, "metadata.name", "")
	addresses := []string{}
	add := func(address string) {
		if address != "" && address != "None" && !slices.Contains(addresses, address) {
			addresses = append(addresses, address)
		}
	}
	switch kind {
	case "pods":
		add(str(manifest, "status.podIP", ""))
		for _, ip := range array(manifest, "status.podIPs") {
			add(str(object(ip), "ip", ""))
		}
		row["hostname"] = str(manifest, "spec.hostname", name)
		if hostname, subdomain := str(manifest, "spec.hostname", ""), str(manifest, "spec.subdomain", ""); hostname != "" && subdomain != "" {
			dns := hostname + "." + subdomain + "." + namespace
			if domain != "" {
				dns += ".svc." + domain
			}
			row["potentialDNS"] = dns
		}
	case "services":
		serviceType := str(manifest, "spec.type", "ClusterIP")
		if str(manifest, "spec.clusterIP", "") == "None" {
			serviceType = "Headless"
		}
		row["serviceType"] = serviceType
		add(str(manifest, "spec.clusterIP", ""))
		for _, ip := range array(manifest, "spec.clusterIPs") {
			value, _ := ip.(string)
			add(value)
		}
		for _, ip := range array(manifest, "spec.externalIPs") {
			value, _ := ip.(string)
			add(value)
		}
		for _, endpoint := range array(manifest, "status.loadBalancer.ingress") {
			add(str(object(endpoint), "ip", str(object(endpoint), "hostname", "")))
		}
		add(str(manifest, "spec.externalName", ""))
		if namespace != "" && name != "" {
			dns := name + "." + namespace
			if domain != "" {
				dns += ".svc." + domain
			}
			row["dns"] = dns
		}
		row["ports"] = array(manifest, "spec.ports")
	default:
		return
	}
	row["addresses"] = addresses
}

func (c cluster) relatedResource(ctx context.Context, b input) (int, obj) {
	if !namespaces.MatchString(b.Namespace) || len(validation.IsDNS1123Subdomain(b.Name)) != 0 {
		return upstream(400)
	}
	source, related := builtIn("services"), resource{ID: "endpointslices", Version: "discovery.k8s.io/v1", Kind: "EndpointSlice", Namespaced: true}
	query := url.Values{"limit": {"100"}}
	if b.Action == "pvcpods" {
		source, related = builtIn("persistentvolumeclaims"), builtIn("pods")
	} else {
		query.Set("labelSelector", "kubernetes.io/service-name="+b.Name)
	}
	if _, code := c.current(ctx, source, b); code != 200 {
		return upstream(code)
	}
	if code := c.allowed(ctx, related, input{Namespace: b.Namespace}, "list"); code != 200 {
		return upstream(code)
	}
	rows := []obj{}
	inUse := false
	for {
		data, code := c.call(ctx, "GET", related.path(b.Namespace)+"?"+query.Encode(), nil)
		if code != 200 {
			return upstream(code)
		}
		for _, value := range array(data, "items") {
			item := object(value)
			if b.Action == "servicebackends" {
				for _, v := range array(item, "endpoints") {
					endpoint := object(v)
					rows = append(rows, obj{"addresses": array(endpoint, "addresses"), "ready": field(endpoint, "conditions.ready"), "name": str(endpoint, "targetRef.name", ""), "kind": str(endpoint, "targetRef.kind", ""), "ports": array(item, "ports")})
				}
				continue
			}
			claims := map[string]bool{}
			for _, v := range array(item, "spec.volumes") {
				volume := object(v)
				if str(volume, "persistentVolumeClaim.claimName", "") == b.Name {
					claims[str(volume, "name", "")] = true
				}
			}
			if len(claims) > 0 {
				phase := str(item, "status.phase", "")
				inUse = inUse || (phase != "Succeeded" && phase != "Failed")
			}
			containers := append([]any{}, array(item, "spec.initContainers")...)
			containers = append(containers, array(item, "spec.containers")...)
			containers = append(containers, array(item, "spec.ephemeralContainers")...)
			for _, v := range containers {
				container := object(v)
				for _, m := range array(container, "volumeMounts") {
					mount := object(m)
					if claims[str(mount, "name", "")] {
						rows = append(rows, obj{"name": str(item, "metadata.name", ""), "container": str(container, "name", ""), "path": str(mount, "mountPath", ""), "phase": str(item, "status.phase", ""), "node": str(item, "spec.nodeName", "")})
					}
				}
			}
		}
		next := str(data, "metadata.continue", "")
		if next == "" {
			break
		}
		if next == query.Get("continue") {
			return upstream(502)
		}
		query.Set("continue", next)
	}
	return 200, obj{"items": rows, "inUse": inUse}
}
