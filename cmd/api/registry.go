package main

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
)

var registryTag = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$`)

func (c cluster) registryManifest(ctx context.Context, path, tag string) (obj, string, string, int) {
	if !registryTag.MatchString(tag) {
		return nil, "", "", 400
	}
	req, err := http.NewRequestWithContext(ctx, "GET", c.host+path+"/manifests/"+tag, nil)
	if err != nil {
		return nil, "", "", 502
	}
	req.Header.Set("Accept", "application/vnd.oci.image.manifest.v1+json, application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json, application/vnd.docker.distribution.manifest.list.v2+json")
	response, err := c.h.Do(req)
	if err != nil {
		return nil, "", "", 502
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case 200:
	case 401, 403, 404, 429:
		return nil, "", "", response.StatusCode
	default:
		return nil, "", "", 502
	}
	raw, err := io.ReadAll(http.MaxBytesReader(nil, response.Body, 2<<20))
	if err != nil {
		return nil, "", "", 502
	}
	digest := fmt.Sprintf("sha256:%x", sha256.Sum256(raw))
	if supplied := response.Header.Get("Docker-Content-Digest"); supplied != "" && supplied != digest {
		return nil, "", "", 502
	}
	var manifest obj
	if decodeObject(raw, &manifest) != nil {
		return nil, "", "", 502
	}
	return manifest, digest, response.Header.Get("Content-Type"), 200
}

func (c cluster) registryDetail(ctx context.Context, path, tag string) (int, obj) {
	manifest, digest, mediaType, status := c.registryManifest(ctx, path, tag)
	if status != 200 {
		return upstream(status)
	}
	referrers, status := c.call(ctx, "GET", path+"/referrers/"+digest, nil)
	items := []obj{}
	for _, value := range array(referrers, "manifests") {
		descriptor := object(value)
		id := str(descriptor, "digest", "")
		if !ociDigest.MatchString(id) {
			continue
		}
		items = append(items, obj{"digest": id, "type": str(descriptor, "artifactType", str(descriptor, "mediaType", ""))})
		if len(items) >= 50 {
			break
		}
	}
	return 200, obj{"digest": digest, "mediaType": str(manifest, "mediaType", mediaType), "layers": len(array(manifest, "layers")), "manifests": len(array(manifest, "manifests")), "referrers": items, "referrerStatus": status}
}

var repositorySegment = regexp.MustCompile(`^[a-z0-9]+(?:[._-]+[a-z0-9]+)*$`)

func registryEndpoint() (namespace, service, port string, status int) {
	namespace, service = os.Getenv("KI2_ZOT_NAMESPACE"), os.Getenv("KI2_ZOT_SERVICE")
	if !namespaces.MatchString(namespace) || !namespaces.MatchString(service) {
		return "", "", "", 404
	}
	port = env("KI2_ZOT_PORT", "5000")
	if !namespaces.MatchString(port) {
		return "", "", "", 502
	}
	return namespace, service, port, 200
}

func registryPath(namespace, service, port string) string {
	return "/api/v1/namespaces/" + namespace + "/services/http:" + service + ":" + port + "/proxy/v2/"
}

func (c cluster) registryInventory(ctx context.Context, b input) (int, obj) {
	namespace, service, port, status := registryEndpoint()
	if status == 404 {
		return failure(404, "이 콘솔에 Zot 레지스트리가 설정되지 않았습니다.")
	}
	if status != 200 {
		return upstream(status)
	}
	path := registryPath(namespace, service, port)
	key := "repositories"
	if b.Action == "registrytags" || b.Action == "registrydetail" {
		if b.Name == "" || len(b.Name) > 255 {
			return upstream(400)
		}
		for _, segment := range strings.Split(b.Name, "/") {
			if !repositorySegment.MatchString(segment) {
				return upstream(400)
			}
		}
		if b.Action == "registrydetail" {
			return c.registryDetail(ctx, path+b.Name, b.Version)
		}
		path += b.Name + "/tags/list"
		key = "tags"
	} else {
		path += "_catalog"
	}
	data, status := c.call(ctx, "GET", path+"?n=100", nil)
	if status != 200 {
		return upstream(status)
	}
	raw := array(data, key)
	rows := make([]string, 0, min(100, len(raw)))
	for _, value := range raw[:min(100, len(raw))] {
		if text, ok := value.(string); ok && len(text) <= 255 {
			rows = append(rows, text)
		}
	}
	return 200, obj{"items": rows, "partial": len(raw) >= 100}
}
