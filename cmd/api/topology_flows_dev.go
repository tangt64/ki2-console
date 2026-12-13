//go:build ki2dev

package main

import (
 "bufio"
 "bytes"
 "context"
 "encoding/json"
 "net"
 "os"
 "os/exec"
 "path/filepath"
 "strings"
 "time"
)

var hubbleSlots=make(chan struct{},2)

func init(){topologyFlowReader=readLocalHubble}

func readLocalHubble(ctx context.Context,c cluster,namespace string)([]obj,error){
 binary,server:=os.Getenv("KI2_DEV_HUBBLE_BIN"),os.Getenv("KI2_DEV_HUBBLE_SERVER")
 host,_,err:=net.SplitHostPort(server)
 if err!=nil||host!="127.0.0.1"||!filepath.IsAbs(binary)||c.host!=os.Getenv("KI2_DEV_HUBBLE_API"){return nil,nil}
 select{case hubbleSlots<-struct{}{}:case <-ctx.Done():return nil,ctx.Err()}
 defer func(){<-hubbleSlots}()
 ctx,cancel:=context.WithTimeout(ctx,3*time.Second);defer cancel()
 cmd:=exec.CommandContext(ctx,binary,"observe","--server",server,"--to-namespace",namespace,"--last","60","--output","jsonpb")
 cmd.Env=[]string{}
 out,err:=cmd.Output()
 if err!=nil{return nil,err}
 return localHubbleFlows(out,namespace,time.Now()),nil
}

func localHubbleFlows(raw []byte,namespace string,now time.Time)[]obj{
 flows:=[]obj{}
 scanned:=bufio.NewScanner(bytes.NewReader(raw))
 scanned.Buffer(make([]byte,4096),256*1024)
 for scanned.Scan(){
  var item obj
  if json.Unmarshal(scanned.Bytes(),&item)!=nil{continue}
  f:=object(item["flow"])
  source,destination:=object(f["source"]),object(f["destination"])
  if destination["namespace"]!=namespace||source["namespace"]==namespace{continue}
  pod:=str(destination,"pod_name",str(destination,"podName",""))
  if pod==""{continue}
  verdict:=str(f,"verdict","")
  if verdict!="FORWARDED"&&verdict!="DROPPED"{continue}
  ts:=str(f,"time",str(item,"time",""))
  at,err:=time.Parse(time.RFC3339Nano,ts)
  if err!=nil||now.Sub(at)>10*time.Second||at.Sub(now)>2*time.Second{continue}
  reason:=str(f,"drop_reason_desc",str(f,"dropReasonDesc",""))
  if !strings.HasPrefix(reason,"POLICY_DENIED"){reason=""}
  flows=append(flows,obj{"time":ts,"pod":pod,"verdict":verdict,"reason":reason})
 }
 return flows
}
