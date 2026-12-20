'use strict';
// Reuses the existing Neon database. Never falls back to ephemeral serverless files.
const M=require('./model');
const orders=require('../orders/store');
let pool, ready;
function db() {
  if(!process.env.DATABASE_URL) {const e=new Error('Connect the dashboard database before tracking live inventory.');e.status=503;throw e;}
  if(!pool) {const {Pool}=require('@neondatabase/serverless');pool=new Pool({connectionString:process.env.DATABASE_URL});}
  return pool;
}
async function init() {
  if(!ready) ready=db().query('CREATE TABLE IF NOT EXISTS pastificio_events (seq BIGSERIAL PRIMARY KEY, request_id TEXT UNIQUE NOT NULL, payload JSONB NOT NULL, created_at TIMESTAMPTZ DEFAULT now())').catch(e=>{ready=null;throw e;});
  await ready;
}
async function read(client) {
  const r=await client.query('SELECT payload FROM pastificio_events ORDER BY seq');
  return M.replay(r.rows.map(x=>x.payload));
}
async function get(week) {
  week=M.monday(week||M.today());
  await init();
  const state=await read(db()), result=M.snapshot(state,week);
  // If the order feed fails, preserve the inventory view and signal uncertainty.
  try {result.demand=M.orderDemand(await orders.list({type:'order'}),week);}
  catch(e) {result.demand=null;}
  return result;
}
async function mutate(body,session) {
  const id=body.requestId;
  if(typeof id!=='string'||!/^[a-zA-Z0-9_-]{16,80}$/.test(id)){const e=new Error('Invalid request ID.');e.status=400;throw e;}
  await init();
  const client=await db().connect();
  try {
    await client.query('BEGIN');
    // Serialise read/validate/append so concurrent staff cannot overdraw a lot.
    await client.query('SELECT pg_advisory_xact_lock(24122026)');
    const existing=await client.query('SELECT request_id FROM pastificio_events WHERE request_id=$1',[id]);
    if(!existing.rows.length){
      const state=await read(client), event=M.validate(state,body);
      event.recordedAt=new Date().toISOString();
      event.recordedBy=String(session.email||session.sub||'admin').slice(0,150);
      await client.query('INSERT INTO pastificio_events(request_id,payload) VALUES($1,$2::jsonb)',[id,JSON.stringify(event)]);
    }
    await client.query('COMMIT');
  } catch(e) {await client.query('ROLLBACK').catch(()=>{});throw e;} finally {client.release();}
  return {ok:true};
}
async function handle(req,res,session,week,body) {
  res.setHeader('Cache-Control','no-store');
  try {return res.status(200).json(req.method==='GET'?await get(week):await mutate(body,session));}
  catch(e){return res.status(e.status||500).json({error:e.status?e.message:'Inventory could not be loaded or saved. Please try again.'});}
}
module.exports={handle,get,mutate};
