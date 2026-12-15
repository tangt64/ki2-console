package main

import (
	"context"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	kyaml "k8s.io/apimachinery/pkg/util/yaml"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
)

// Limit predictions to direct Helm claims and StatefulSet templates in the release namespace.
func helmStorage(ctx context.Context, cfg *rest.Config, ns, manifest string) (string, string) {
	const unknown = "데이터 유지 여부 확인 불가 · PVC와 StatefulSet 조회 권한 및 보존 정책을 확인하세요."
	dec := kyaml.NewYAMLOrJSONDecoder(strings.NewReader(manifest), 4096)
	claims := map[string]bool{}
	sets := map[string]bool{}
	external := map[string]bool{}
	for {
		var doc struct {
			Kind     string
			Metadata metav1.ObjectMeta
			Spec     struct {
				VolumeClaimTemplates []struct{ Metadata metav1.ObjectMeta }
				Template             struct {
					Spec struct {
						Volumes []struct{ PersistentVolumeClaim *struct{ ClaimName string } }
					}
				}
			}
		}
		err := dec.Decode(&doc)
		if err == io.EOF {
			break
		}
		if err != nil {
			return unknown, ""
		}
		m := doc.Metadata
		switch doc.Kind {
		case "Namespace":
			if m.Name == ns && m.Annotations["helm.sh/resource-policy"] != "keep" {
				return "데이터 손실 위험 · 네임스페이스 삭제 시 내부 PVC도 삭제될 수 있습니다.", ""
			}
		case "PersistentVolumeClaim":
			if m.Namespace != "" && m.Namespace != ns {
				return unknown, ""
			}
			claims[m.Name] = m.Annotations["helm.sh/resource-policy"] == "keep"
		case "StatefulSet":
			if len(doc.Spec.VolumeClaimTemplates) > 0 {
				if m.Namespace != "" && m.Namespace != ns {
					return unknown, ""
				}
				sets[m.Name] = true
			}
		}
		for _, v := range doc.Spec.Template.Spec.Volumes {
			if v.PersistentVolumeClaim != nil {
				external[v.PersistentVolumeClaim.ClaimName] = true
			}
		}
	}
	if len(claims)+len(sets)+len(external) == 0 {
		return "직접 관리하는 PVC가 감지되지 않았습니다. 임시 저장소의 데이터는 삭제될 수 있습니다.", ""
	}
	client, err := kubernetes.NewForConfig(cfg)
	if err != nil {
		return unknown, ""
	}
	pvcs, err := client.CoreV1().PersistentVolumeClaims(ns).List(ctx, metav1.ListOptions{})
	if apierrors.IsForbidden(err) {
		return "데이터 유지 여부 확인 불가 · " + ns + " 네임스페이스의 PVC 조회 권한이 없습니다. 삭제 전 관리자에게 보존 여부를 확인하세요.", ""
	}
	if err != nil {
		return unknown, ""
	}
	policies := map[string]string{}
	var ids, lines []string
	for name := range sets {
		sts, err := client.AppsV1().StatefulSets(ns).Get(ctx, name, metav1.GetOptions{})
		if err != nil {
			return unknown, ""
		}
		policy := "Retain"
		if p := sts.Spec.PersistentVolumeClaimRetentionPolicy; p != nil && p.WhenDeleted != "" {
			policy = string(p.WhenDeleted)
		}
		for _, t := range sts.Spec.VolumeClaimTemplates {
			policies[t.Name+"-"+name+"-"] = policy
		}
		ids = append(ids, string(sts.UID)+policy)
	}
	for _, p := range pvcs.Items {
		state := ""
		if keep, ok := claims[p.Name]; ok {
			state = "삭제 예정 · Helm keep 없음"
			if keep && p.Annotations["helm.sh/resource-policy"] == "keep" {
				state = "유지 예정 · Helm keep"
			} else if keep || p.Annotations["helm.sh/resource-policy"] == "keep" {
				state = "확인 필요 · Helm 정책 불일치"
			}
			delete(claims, p.Name)
		} else if i := strings.LastIndexByte(p.Name, '-'); i >= 0 {
			if policy, ok := policies[p.Name[:i+1]]; ok {
				if _, err := strconv.ParseUint(p.Name[i+1:], 10, 32); err == nil {
					state = "삭제 위험 · StatefulSet " + policy
					if policy == "Retain" {
						state = "유지 예정 · StatefulSet Retain"
					}
				}
			}
		}
		if state == "" && external[p.Name] {
			state = "확인 필요 · 별도 PVC 참조"
		}
		if state == "" {
			continue
		}
		delete(external, p.Name)
		if p.DeletionTimestamp != nil {
			state = "삭제 중"
		} else if len(p.OwnerReferences) > 0 || p.Status.Phase != "Bound" {
			state = "확인 필요 · 소유 관계 또는 바인딩 상태 확인"
		}
		ids = append(ids, string(p.UID))
		lines = append(lines, fmt.Sprintf("%s/%s · %s · %s", ns, p.Name, p.Status.Phase, state))
	}
	for name := range claims {
		external[name] = true
	}
	for name := range external {
		lines = append(lines, ns+"/"+name+" · PVC 확인 불가")
	}
	if len(lines) == 0 {
		return unknown, ""
	}
	sort.Strings(lines)
	sort.Strings(ids)
	return "데이터 유지 여부 · PVC " + strconv.Itoa(len(lines)) + "건\n" + strings.Join(lines, "\n") + "\n릴리스만 삭제할 때의 예상입니다. 삭제 전 중요한 데이터는 백업하세요.", strings.Join(ids, ",")
}
