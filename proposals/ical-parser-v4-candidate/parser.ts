import * as RRuleModule from "npm:rrule@2.8.1";
const rrulestr = (RRuleModule as any).rrulestr ?? (RRuleModule as any).default?.rrulestr;
const MAX_EVENTS = 1000;

function dateOnly(v: string): string | null {
  const m=v.match(/^(\d{8})/); if(!m)return null;
  const s=m[1],y=+s.slice(0,4),mo=+s.slice(4,6),d=+s.slice(6,8);
  const dt=new Date(Date.UTC(y,mo-1,d));
  if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d)return null;
  return s.slice(0,4)+"-"+s.slice(4,6)+"-"+s.slice(6,8);
}
type IcsProp={value:string;params:Record<string,string>};
type RawEvent={props:Record<string,IcsProp[]>};
type EventItem={uid:string;externalId:string;start:string;end:string;cancelled:boolean;summary:string};
function unfoldIcs(input:string):string[]{
 return input.replace(/\r\n/g,"\n").replace(/\r/g,"\n").split("\n").reduce((a,line)=>{
  if(/^[ \t]/.test(line)&&a.length)a[a.length-1]+=line.slice(1);else a.push(line);return a;
 },[] as string[]);
}
function parseProp(line:string):[string,IcsProp]|null{
 const n=line.indexOf(":");if(n<1)return null;
 const left=line.slice(0,n).split(";"),key=left.shift()!.toUpperCase(),params:Record<string,string>={};
 for(const p of left){const i=p.indexOf("=");if(i>0)params[p.slice(0,i).toUpperCase()]=p.slice(i+1).replace(/^"|"$/g,"");}
 return [key,{value:line.slice(n+1).trim(),params}];
}
function prop(e:RawEvent,key:string):IcsProp|undefined{return e.props[key]?.[0];}
function localDateFromParts(y:number,m:number,d:number):string|null{
 return dateOnly(String(y).padStart(4,"0")+String(m).padStart(2,"0")+String(d).padStart(2,"0"));
}
function toDateKey(p:IcsProp):string|null{
 const m=p.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);if(!m)return null;
 const y=+m[1],mo=+m[2],d=+m[3];if(!m[4])return localDateFromParts(y,mo,d);
 const hh=+m[4],mm=+m[5],ss=+(m[6]||0);if(hh>23||mm>59||ss>60)return null;
 if(m[7]==="Z"&&p.params.TZID){
  const dt=new Date(Date.UTC(y,mo-1,d,hh,mm,ss));
  try{return new Intl.DateTimeFormat("en-CA",{timeZone:p.params.TZID,year:"numeric",month:"2-digit",day:"2-digit"}).format(dt);}catch{return null;}
 }
 return localDateFromParts(y,mo,d);
}
function wallClockDate(p:IcsProp):Date|null{
 const m=p.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);if(!m)return null;
 const dt=new Date(Date.UTC(+m[1],+m[2]-1,+m[3],+(m[4]||0),+(m[5]||0),+(m[6]||0)));
 return Number.isNaN(dt.getTime())?null:dt;
}
function daySpan(start:string,end:string):number{
 return Math.max(1,Math.round((Date.parse(end+"T00:00:00Z")-Date.parse(start+"T00:00:00Z"))/86400000));
}
function addDays(key:string,days:number):string{
 const d=new Date(key+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);
}
function dayOffset(from:string,to:string):number{
 return Math.round((Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000);
}
export function parseCalendar(input:string):EventItem[]{
 const rawEvents:RawEvent[]=[];let current:RawEvent|null=null;
 for(const line of unfoldIcs(input)){
  if(line.toUpperCase()==="BEGIN:VEVENT"){current={props:{}};continue;}
  if(line.toUpperCase()==="END:VEVENT"){if(current)rawEvents.push(current);current=null;continue;}
  if(!current)continue;const parsed=parseProp(line);if(parsed)(current.props[parsed[0]]||=[]).push(parsed[1]);
 }
 const masters=new Map<string,RawEvent>(),overrides=new Map<string,RawEvent>();
 const rangeOverrides:Array<{uid:string;recurrenceKey:string;event:RawEvent}>=[];
 for(const e of rawEvents){const uid=prop(e,"UID")?.value||"";if(!uid)continue;
  const rid=prop(e,"RECURRENCE-ID");
  if(rid){
   const k=toDateKey(rid);
   if(k){
    if(rid.params.RANGE?.toUpperCase()==="THISANDFUTURE"){
     rangeOverrides.push({uid,recurrenceKey:k,event:e});
    }else{
     overrides.set(uid+"|"+k,e);
    }
   }
  }else masters.set(uid,e);
 }
 const out:EventItem[]=[],now=new Date(),horizon=new Date(now);
 horizon.setUTCMonth(horizon.getUTCMonth()+12);
 for(const [uid,e] of masters){
  const sp=prop(e,"DTSTART"),ep=prop(e,"DTEND");if(!sp||!ep)continue;
  const sk=toDateKey(sp),ek=toDateKey(ep);if(!sk||!ek||ek<=sk)continue;
  const duration=daySpan(sk,ek),rule=prop(e,"RRULE")?.value,exdates=new Set<string>();
  for(const ex of e.props.EXDATE||[])for(const v of ex.value.split(",")){const k=toDateKey({value:v,params:ex.params});if(k)exdates.add(k);}
  let starts:Date[]=[];
  if(rule){
   const dtstart=wallClockDate(sp);if(!dtstart)continue;
   try{
    const dt=dtstart.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
    const parsed=rrulestr("DTSTART:"+dt+"\nRRULE:"+rule);
    // Include every recurrence whose calendar date is today, even if its
    // midnight DTSTART is earlier than the current clock time.
    const rangeStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
    starts=parsed.between(rangeStart,horizon,true);
   }catch(err){console.error("RRULE_PARSE_ERROR", err);continue;}
  }else{const d=wallClockDate(sp);if(d)starts=[d];}
  // RDATE contributes additional recurrence instances to the DTSTART/RRULE set.
  const recurrenceWindowStart=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()));
  for(const rdate of e.props.RDATE||[]){
   for(const value of rdate.value.split(",")){
    const d=wallClockDate({value,params:rdate.params});
    if(d&&d>=recurrenceWindowStart&&d<=horizon)starts.push(d);
   }
  }
  const uniqueStarts=new Map<string,Date>();
  for(const d of starts){
   const key=localDateFromParts(d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate());
   if(key&&!uniqueStarts.has(key))uniqueStarts.set(key,d);
  }
  starts=[...uniqueStarts.values()].sort((a,b)=>a.getTime()-b.getTime());
  for(const occurrence of starts){
   const key=localDateFromParts(occurrence.getUTCFullYear(),occurrence.getUTCMonth()+1,occurrence.getUTCDate());if(!key)continue;
   const override=overrides.get(uid+"|"+key);if(exdates.has(key)&&!override)continue;
   const ranges=rangeOverrides.filter(x=>x.uid===uid&&x.recurrenceKey<=key).sort((a,b)=>a.recurrenceKey.localeCompare(b.recurrenceKey));
   const range=ranges.length?ranges[ranges.length-1]:undefined;
   let effective=e,os=key,oe=addDays(key,duration);
   if(override){
    effective=override;
    const overrideStart=prop(override,"DTSTART"),overrideEnd=prop(override,"DTEND");
    os=overrideStart?toDateKey(overrideStart)||key:key;
    oe=overrideEnd?toDateKey(overrideEnd)||addDays(os,duration):addDays(os,duration);
   }else if(range){
    effective=range.event;
    const rangeStartProp=prop(range.event,"DTSTART"),rangeEndProp=prop(range.event,"DTEND");
    const rangeStart=rangeStartProp?toDateKey(rangeStartProp):null;
    const rangeEnd=rangeEndProp?toDateKey(rangeEndProp):null;
    if(!rangeStart||!rangeEnd||rangeEnd<=rangeStart)continue;
    os=addDays(key,dayOffset(range.recurrenceKey,rangeStart));
    oe=addDays(os,daySpan(rangeStart,rangeEnd));
   }
   if(!os||!oe||oe<=os)continue;
   const recurring=!!rule||!!override||!!range||exdates.size>0;
   out.push({uid,externalId:recurring?uid+"::"+key:uid,start:os,end:oe,
    cancelled:prop(effective,"STATUS")?.value.toUpperCase()==="CANCELLED",
    summary:prop(effective,"SUMMARY")?.value||prop(e,"SUMMARY")?.value||""});
   if(out.length>=MAX_EVENTS)break;
  }
  if(out.length>=MAX_EVENTS)break;
 }
 return out.slice(0,MAX_EVENTS);
}
