export const modes=['My Peers','Discover','Trending'];
const keys={feed:'feed',hidden:'hidden-questions',dismissed:'dismissed',reminders:'unanswered',pending:'pending-preferences'};
const key=(uid,name)=>'peersetu:'+keys[name]+':'+(uid||'guest');
function clean(input){
  const out={};
  if(modes.includes(input?.mode))out.mode=input.mode;
  for(const name of ['worldwide','reminders'])
    if(typeof input?.[name]==='boolean')out[name]=input[name];
  for(const name of ['interests','hidden','dismissed'])
    if(Array.isArray(input?.[name]))out[name]=[...new Set(input[name].filter(x=>typeof x==='string'&&x.length))];
  return out;
}
export function createPreferenceStore({db,storage,notify}){
  let queue=Promise.resolve();
  const pending=new Map();
  function read(uid,name){
    try{
      const raw=storage().getItem(key(uid,name));
      if(raw===null)return;
      return name==='reminders'?raw==='yes':JSON.parse(raw);
    }catch{return undefined;}
  }
  function legacy(uid){
    const feed=read(uid,'feed');
    return clean({mode:feed?.mode,interests:feed?.interests,worldwide:feed?.worldwide,
      hidden:read(uid,'hidden'),dismissed:read(uid,'dismissed'),reminders:read(uid,'reminders')});
  }
  function enqueue(task){
    const result=queue.then(task);
    queue=result.catch(()=>{});
    return result;
  }
  function save(uid,patch){
    if(!uid){
      try{storage().setItem(key(null,'feed'),JSON.stringify({...legacy(null),...clean(patch)}));}
      catch{notify(uid,'Preferences will last for this session only.');}
      return;
    }
    const changes={...clean(read(uid,'pending')),...pending.get(uid),...clean(patch)};
    pending.set(uid,changes);
    try{storage().setItem(key(uid,'pending'),JSON.stringify(changes));}catch{}
    return enqueue(()=>sync(uid));
  }
  async function sync(uid){
    const prior=legacy(uid);
    if(!uid)return prior;
    const changes=pending.get(uid)??clean(read(uid,'pending'));
    try{
      const {data,error}=await db.rpc('sync_feed_preferences',{owner_id:uid,legacy:prior,changes});
      if(error||!data)throw error;
      try{
        for(const name of ['feed','hidden','dismissed','reminders'])storage().removeItem(key(uid,name));
        if(JSON.stringify(read(uid,'pending'))===JSON.stringify(changes))storage().removeItem(key(uid,'pending'));
      }catch{}
      if(pending.get(uid)===changes)pending.delete(uid);
      return {...clean(data),...pending.get(uid)};
    }catch{
      notify(uid,'Preferences could not sync. Please reconnect and refresh.');
      return {...prior,...changes,...pending.get(uid)};
    }
  }
  return {save,load:uid=>enqueue(()=>sync(uid)),flush:()=>queue};
}
