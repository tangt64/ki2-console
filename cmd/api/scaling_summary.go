package main

import quantity "k8s.io/apimachinery/pkg/api/resource"

func controllerName(m obj) string {
	for _, ref := range array(m, "metadata.ownerReferences") {
		owner := object(ref)
		if owner["controller"] == true {
			return str(owner, "kind", "Controller") + "/" + str(owner, "name", "")
		}
	}
	return ""
}
func scalingSummary(row, m obj, kind string) {
	switch kind {
	case "ReplicaSet":
		if owner := controllerName(m); owner != "" {
			row["scaleOwner"] = owner
		}
	case "HorizontalPodAutoscaler":
		if field(m, "status.currentReplicas") != nil && field(m, "status.desiredReplicas") != nil {
			row["hpa"] = obj{"current": num(m, "status.currentReplicas", 0), "desired": num(m, "status.desiredReplicas", 0), "min": num(m, "spec.minReplicas", 1), "max": num(m, "spec.maxReplicas", 0)}
		}
	case "VerticalPodAutoscaler":
		bars := []obj{}
		for _, v := range array(m, "status.recommendation.containerRecommendations") {
			item := object(v)
			for _, key := range []string{"cpu", "memory"} {
				target, e := quantity.ParseQuantity(str(item, "target."+key, ""))
				upper, u := quantity.ParseQuantity(str(item, "upperBound."+key, ""))
				if e != nil || u != nil || upper.Sign() <= 0 || target.Sign() < 0 {
					continue
				}
				bars = append(bars, obj{"label": str(item, "containerName", "") + " " + key, "target": target.String(), "upper": upper.String(), "ratio": target.AsApproximateFloat64() / upper.AsApproximateFloat64()})
			}
			if len(bars) >= 10 {
				break
			}
		}
		if len(bars) > 0 {
			row["vpa"] = bars
		}
	}
}
