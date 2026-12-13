package main

import (
	"encoding/json"
	"os"
	"strings"

	"k8s.io/apimachinery/pkg/util/validation"
)

type clusterSettings struct {
	DNSDomain         string `json:"dnsDomain"`
	PVCInspectorImage string `json:"pvcInspectorImage"`
}

func settingsForCluster(host string) clusterSettings {
	var settings clusterSettings
	if raw, configured := os.LookupEnv("KI2_CLUSTER_SETTINGS"); configured {
		var clusters map[string]clusterSettings
		if json.Unmarshal([]byte(raw), &clusters) == nil {
			settings = clusters[strings.TrimSuffix(host, "/")]
		}
	} else {
		settings = clusterSettings{
			DNSDomain:         os.Getenv("KI2_CLUSTER_DOMAIN"),
			PVCInspectorImage: os.Getenv("KI2_PVC_INSPECTOR_IMAGE"),
		}
	}
	if len(validation.IsDNS1123Subdomain(settings.DNSDomain)) != 0 {
		settings.DNSDomain = ""
	}
	return settings
}
