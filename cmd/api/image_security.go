package main

import (
	"context"
	"net/url"
	"regexp"
	"strings"
)

var repositoryPath = regexp.MustCompile("^[a-z0-9]+([._-]+[a-z0-9]+)*(/[a-z0-9]+([._-]+[a-z0-9]+)*)+$")
var runtimeDigest = regexp.MustCompile("^sha256:[0-9a-f]{64}$")

type imageUsage struct {
	Owners map[string]string `json:"owners"`
	Image  string            `json:"image"`
	Digest string            `json:"digest"`
	Pods   []string          `json:"pods"`
}

func collectUsage(pod obj, images map[string]*imageUsage) {
	ns, name := str(pod, "metadata.namespace", ""), str(pod, "metadata.name", "")
	for _, pair := range [][2]string{{"containers", "containerStatuses"}, {"initContainers", "initContainerStatuses"}, {"ephemeralContainers", "ephemeralContainerStatuses"}} {
		refs := map[string]string{}
		for _, raw := range array(pod, "spec."+pair[0]) {
			container := object(raw)
			refs[str(container, "name", "")] = str(container, "image", "")
		}
		for _, raw := range array(pod, "status."+pair[1]) {
			status := object(raw)
			container := str(status, "name", "")
			id := str(status, "imageID", "")
			if _, rest, ok := strings.Cut(id, "://"); ok {
				id = rest
			}
			if _, digest, ok := strings.Cut(id, "@"); ok && runtimeDigest.MatchString(digest) {
				refs[container] = id
			} else if refs[container] == "" {
				refs[container] = str(status, "image", "")
			}
		}
		for container, ref := range refs {
			if ref == "" {
				continue
			}
			repo, digest, ok := strings.Cut(ref, "@")
			if !ok || !runtimeDigest.MatchString(digest) {
				repo = ref
				digest = ""
			} else if pos := strings.LastIndex(repo, ":"); pos > strings.LastIndex(repo, "/") {
				repo = repo[:pos]
			}
			key := repo + "@" + digest
			if images[key] == nil {
				images[key] = &imageUsage{Image: repo, Digest: digest}
			}
			if images[key].Owners == nil {
				images[key].Owners = map[string]string{}
			}
			for _, ref := range array(pod, "metadata.ownerReferences") {
				o := object(ref)
				if o["controller"] == true {
					images[key].Owners[ns+"/"+name] = str(o, "kind", "") + "/" + str(o, "name", "")
				}
			}
			images[key].Pods = append(images[key].Pods, ns+"/"+name+" · "+container)
		}
	}
}

func (c cluster) imageSecurity(ctx context.Context, b input) (int, obj) {
	if b.Namespace != "" && !namespaces.MatchString(b.Namespace) {
		return upstream(400)
	}
	images := map[string]*imageUsage{}
	cursor := ""
	for {
		page, code := c.call(ctx, "GET", builtIn("pods").path(b.Namespace)+"?limit=100&continue="+url.QueryEscape(cursor), nil)
		if code != 200 {
			return upstream(code)
		}
		for _, raw := range array(page, "items") {
			collectUsage(object(raw), images)
		}
		cursor = str(page, "metadata.continue", "")
		if cursor == "" {
			break
		}
	}
	if b.Input == "" {
		return 200, obj{"images": images}
	}
	usage := images[b.Input]
	if usage == nil {
		return upstream(404)
	}
	if usage.Digest == "" {
		return 200, obj{"state": "다이제스트 확인 불가"}
	}
	return c.reports(ctx, b.Namespace, usage)
}
