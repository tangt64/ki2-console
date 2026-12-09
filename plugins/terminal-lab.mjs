// Server-side launch policy example. No token, URL or kubeconfig from a browser.
export function launch({user,record,remote,origins}){
  if(!user?.id||!record?.clusterUuid||!record.userId||!['admin'].includes(user.role)&&String(user.id)!==String(record.userId))return null
  if(['deleted','delete_complete','failed','error'].includes(String(record.status).toLowerCase()))return null
  if(!remote||remote.status!=='create_complete'||remote.clusterUuid!==record.clusterUuid)return null
  const target=origins.get(record.clusterUuid)
  if(!target)return null
  const url=new URL(target)
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')return null
  return url.origin+'/'
}
