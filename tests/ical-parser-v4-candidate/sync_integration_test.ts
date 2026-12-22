import { syncOne } from "../../proposals/ical-parser-v4-candidate/index.ts";

type Row = Record<string, any>;
class FakeQuery {
  table: string; db: FakeAdmin; action = "select"; payload: any = null; filters: [string, any][] = [];
  constructor(db: FakeAdmin, table: string) { this.db=db; this.table=table; }
  select(_fields?: string) { return this; }
  eq(key: string, value: any) { this.filters.push([key,value]); return this; }
  not(_key: string, _op: string, _value: any) { return this; }
  insert(value: any) { this.action="insert"; this.payload=value; return this; }
  update(value: any) { this.action="update"; this.payload=value; return this; }
  async single() { return this.execute(true); }
  async maybeSingle() { return this.execute(false); }
  then(resolve: (v:any)=>any, reject?: (e:any)=>any) { return this.execute(false).then(resolve,reject); }
  async execute(single: boolean) {
    const rows=this.db.tables[this.table] ||= [];
    const matches=()=>rows.filter(row=>this.filters.every(([k,v])=>row[k]===v));
    if(this.action==="insert") {
      const values=Array.isArray(this.payload)?this.payload:[this.payload];
      const added=values.map((v:any)=>({...v,id:v.id||this.db.nextId(this.table)}));
      rows.push(...added);
      return {data:single?added[0]:added,error:null};
    }
    if(this.action==="update") {
      const found=matches(); found.forEach(row=>Object.assign(row,this.payload));
      return {data:single?found[0]||null:found,error:null};
    }
    const found=matches();
    return {data:single?(found[0]||null):found,error:null};
  }
}
class FakeAdmin {
  tables: Record<string,Row[]> = {
    properties:[{id:"property-1",company_id:"company-1"}],
    reservations:[],calendar_sync_logs:[],calendar_connections:[]
  };
  counters: Record<string,number> = {};
  from(table:string) { return new FakeQuery(this,table); }
  nextId(table:string) { this.counters[table]=(this.counters[table]||0)+1; return table+"-"+this.counters[table]; }
}
function datePlus(days:number) {
  const d=new Date(); d.setUTCDate(d.getUTCDate()+days); return d.toISOString().slice(0,10).replace(/-/g,"");
}
function makeCalendar(start:string,end:string,status="CONFIRMED") {
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:integration-booking-1\r\nDTSTART;VALUE=DATE:${start}\r\nDTEND;VALUE=DATE:${end}\r\nSTATUS:${status}\r\nSUMMARY:Integration reservation\r\nEND:VEVENT\r\nEND:VCALENDAR`;
}
const connection={id:"connection-1",company_id:"company-1",property_id:"property-1",provider:"Airbnb",
  inbound_ical_url:"https://www.airbnb.com/calendar/ical/test.ics",import_enabled:true};

Deno.test("sync integration creates once, remains idempotent, updates dates, and applies cancellation", async () => {
  const admin=new FakeAdmin();
  const originalFetch=globalThis.fetch;
  let calendar=makeCalendar(datePlus(10),datePlus(12));
  globalThis.fetch=(async()=>new Response(calendar,{status:200,headers:{"content-type":"text/calendar"}})) as typeof fetch;
  try {
    const first=await syncOne(admin as any,connection);
    if(first.reservations_created!==1) throw new Error("First sync should create exactly one reservation. Result="+JSON.stringify(first)+" logs="+JSON.stringify(admin.tables.calendar_sync_logs));
    if(admin.tables.reservations.length!==1) throw new Error("Expected one stored reservation after first sync.");

    const second=await syncOne(admin as any,connection);
    if(second.reservations_created!==0||second.reservations_updated!==0) throw new Error("Repeated sync must not create or update an unchanged reservation.");
    if(admin.tables.reservations.length!==1) throw new Error("Repeated sync created a duplicate.");

    calendar=makeCalendar(datePlus(11),datePlus(13));
    const third=await syncOne(admin as any,connection);
    if(third.reservations_updated!==1||third.reservations_created!==0) throw new Error("Changed dates should update the existing reservation.");
    if(admin.tables.reservations[0].check_in!==datePlus(11).replace(/^(\d{4})(\d{2})(\d{2})$/,"$1-$2-$3")) throw new Error("Updated check-in date was not persisted.");

    calendar=makeCalendar(datePlus(11),datePlus(13),"CANCELLED");
    const fourth=await syncOne(admin as any,connection);
    if(fourth.reservations_cancelled!==1) throw new Error("Cancelled iCal event should cancel the existing reservation.");
    if(admin.tables.reservations[0].reservation_status!=="Cancelled") throw new Error("Cancellation status was not persisted.");
  } finally { globalThis.fetch=originalFetch; }
});
