import {randomUUID} from 'node:crypto';

// Compare wall-clock minutes so a repeated DST hour runs once and a skipped
// minute runs at the first available tick. A restart coalesces missed periods.
function localMinute(now, zone) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }).formatToParts(now);
  const {year,month,day,hour,minute} = Object.fromEntries(parts.map(p=>[p.type,p.value]));
  return year+'-'+month+'-'+day+'T'+hour+':'+minute;
}

export function nextLocal(loop, now) {
  if (!['daily','weekly'].includes(loop.trigger_kind)) return null;
  const local = localMinute(now,loop.zone);
  const date = new Date(local.slice(0,10)+'T00:00Z');
  const weekly = loop.trigger_kind==='weekly';
  let days = weekly ? (loop.weekday-date.getUTCDay()+7)%7 : 0;
  if (!days && local.slice(11)>=loop.at_time) days = weekly ? 7 : 1;
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10)+'T'+loop.at_time;
}

export function createLoops({agents,one,all,run,transaction,fail,str}) {
  function get(owner,id) {
    const row = one('SELECT * FROM agent_loops WHERE owner=? AND id=?',owner,id);
    if (!row) fail(404,'Loop not found');
    return {...row,context_refs:JSON.parse(row.context_refs)};
  }

  function list(owner) {
    return all(`SELECT l.*,r.state AS last_state,r.created_at AS last_at,r.id AS last_id,
      (SELECT count(*) FROM loop_events WHERE loop_id=l.id) AS queued
      FROM agent_loops l LEFT JOIN agent_runs r ON r.id=(
        SELECT id FROM agent_runs WHERE loop_id=l.id ORDER BY created_at DESC LIMIT 1)
      WHERE l.owner=? ORDER BY l.created_at DESC`,owner)
      .map(row=>({...row,context_refs:JSON.parse(row.context_refs)}));
  }

  function save(user,body,id=null) {
    const owner=user.id;
    const previous=id && get(owner,id);
    if (!previous && one('SELECT count(*) AS n FROM agent_loops WHERE owner=?',owner).n>=20)
      fail(400,'You can save up to 20 loops. Remove one to make room.');
    const name=str(body,'name',70), prompt=str(body,'prompt',4000);
    const {agent,trigger_kind:kind,zone='UTC',at_time:at='09:00',weekday=1,context_refs:refs=[]}=body;
    const event=user.role==='creator'?'project':'campaign';
    if (!['spark','kin'].includes(agent) || !['manual','daily','weekly',event].includes(kind))
      fail(400,'Choose a valid agent and trigger.');
    if (typeof zone!=='string' || zone.length>80 || typeof at!=='string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at) ||
        !Number.isInteger(weekday) || weekday<0 || weekday>6) fail(400,'Check the schedule.');
    try { localMinute(new Date(),zone); } catch { fail(400,'Unknown time zone.'); }
    if (!Array.isArray(refs) || refs.length>(kind===event?0:8) ||
        refs.some(r=>!r || typeof r.id!=='string' || typeof r.kind!=='string'))
      fail(400,'Choose up to eight records. Event loops use only the triggering record.');
    const clean=refs.map(({kind,id})=>({kind,id}));
    agents.context(owner,clean);
    const key=id||randomUUID(),now=new Date();
    const next=nextLocal({trigger_kind:kind,zone,at_time:at,weekday},now);
    const args=[agent,name,prompt,JSON.stringify(clean),kind,zone,at,weekday,next];
    if (previous) {
      transaction(()=>{
        run(`UPDATE agent_loops SET agent=?,name=?,prompt=?,context_refs=?,trigger_kind=?,zone=?,at_time=?,
          weekday=?,next_local=?,error='' WHERE id=? AND owner=?`,...args,key,owner);
        if (previous.trigger_kind!==kind) run('DELETE FROM loop_events WHERE loop_id=?',key);
      });
    } else {
      run(`INSERT INTO agent_loops(agent,name,prompt,context_refs,trigger_kind,zone,at_time,weekday,next_local,id,owner,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,...args,key,owner,now.toISOString());
    }
    return get(owner,key);
  }

  function pause(owner,id,paused) {
    const loop=get(owner,id);
    if (typeof paused!=='boolean') fail(400,'Choose pause or resume.');
    transaction(()=>{
      run("UPDATE agent_loops SET paused=?,next_local=?,error='' WHERE id=?",Number(paused),nextLocal(loop,new Date()),id);
      if (paused) run('DELETE FROM loop_events WHERE loop_id=?',id);
    });
    return get(owner,id);
  }

  function remove(owner,id) {
    get(owner,id);
    run('DELETE FROM agent_loops WHERE id=? AND owner=?',id,owner);
    return {deleted:true};
  }

  function dispatch(user,loop,request_key,trigger,refs) {
    return agents.start(user,{agent:loop.agent,prompt:loop.prompt,context_refs:refs,request_key},
      {id:loop.id,name:loop.name,trigger});
  }

  function runNow(user,id,body) {
    const loop=get(user.id,id);
    if (['project','campaign'].includes(loop.trigger_kind))
      fail(400,'Save a project or create a campaign to run this loop.');
    return dispatch(user,loop,body.request_key,'manual',loop.context_refs);
  }

  function tick(now=new Date()) {
    if (!agents.available) return;
    const work=all(`SELECT l.*,u.role,e.id AS event_id,e.record_id FROM agent_loops l
      JOIN users u ON u.id=l.owner LEFT JOIN loop_events e ON e.id=(
        SELECT min(id) FROM loop_events WHERE loop_id=l.id)
      WHERE paused=0 AND (next_local IS NOT NULL OR e.id IS NOT NULL)
      ORDER BY coalesce(next_local,''),e.id`);
    for (const loop of work) {
      if (loop.next_local && localMinute(now,loop.zone)<loop.next_local) continue;
      const refs=loop.event_id?[{kind:loop.trigger_kind,id:loop.record_id}]:JSON.parse(loop.context_refs);
      try {
        transaction(()=>{
          dispatch({id:loop.owner,role:loop.role},loop,randomUUID(),loop.trigger_kind,refs);
          if (loop.event_id) run('DELETE FROM loop_events WHERE id=?',loop.event_id);
          else run('UPDATE agent_loops SET next_local=? WHERE id=?',nextLocal(loop,now),loop.id);
        });
      } catch (error) {
        // Keep pending work during another reply or when the daily quota is full.
        if ([409,429,503].includes(error.status)) continue;
        if (![400,404].includes(error.status)) throw error;
        run('UPDATE agent_loops SET paused=1,error=? WHERE id=?',error.message,loop.id);
      }
    }
  }
  return {list,save,pause,remove,runNow,tick};
}
