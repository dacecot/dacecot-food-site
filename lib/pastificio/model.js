'use strict';
// All weights are integers in grams; filled shapes marked portions use integer portions.
const PRODUCTS = Object.freeze({
  Tagliatelle:'g', Spaghetti:'g', Bucatini:'g', Mafalde:'g', Rigatoni:'g', Fusilli:'g',
  Paccheri:'g', Gigli:'g', Radiatori:'g', Caserecce:'g', Gnocchi:'g',
  'Fresh Pasta Sheets':'g', 'Traditional Tortellini':'g',
  'Ravioli Ricotta e Spinaci':'portion', Cappellacci:'portion', Pappardelle:'g',
  'Tagliatelle Paglia e Fieno':'g', 'Squid Ink Spaghetti':'g', Garganelli:'g',
  Orecchiette:'g', Trofie:'g', Busiate:'g', Strozzapreti:'g',
  'Agnolotti del Plin':'portion', Casoncelli:'portion', Balanzoni:'portion',
  'Squid Ink Raviolo':'portion', Culurgiones:'portion'
});
function fail(msg) { const e = new Error(msg); e.status = 400; throw e; }
function day(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail('Choose a valid date.');
  const d = new Date(v+'T00:00:00Z');
  if (!Number.isFinite(+d) || d.toISOString().slice(0,10)!==v) fail('Choose a valid date.');
  return v;
}
function monday(v) {
  const d = new Date(day(v)+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  return d.toISOString().slice(0,10);
}
function today() {
  const p = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Edmonton',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get = k => p.find(x=>x.type===k).value;
  return get('year')+'-'+get('month')+'-'+get('day');
}
function quantity(n, positive=false) {
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < (positive?1:0) || n>1000000) fail('Enter a valid quantity.');
  return n;
}
function clean(v,max,required=false) {
  if (typeof v!=='string') v='';
  v=v.trim();
  if (v.length>max || (required && !v)) fail('Complete all required fields (maximum '+max+' characters).');
  return v;
}
function product(v) {
  if (!Object.prototype.hasOwnProperty.call(PRODUCTS,v)) fail('Choose a pasta shape.');
  return v;
}
function place(v) { if(v!=='market'&&v!=='restaurant') fail('Choose a destination.'); return v; }
function empty() { return {plans:{},batches:{},events:[]}; }
const key = (w,p) => w+'|'+p;
function apply(s,e) {
  if(e.action==='plan') s.plans[key(e.week,e.product)]={week:e.week,product:e.product,market:e.market,restaurant:e.restaurant};
  if(e.action==='batch') s.batches[e.lot]={...e,marketRemaining:e.market,restaurantRemaining:e.restaurant};
  if(e.action==='movement') {
    const b=s.batches[e.lot];
    b[e.from+'Remaining']-=e.amount;
    if(e.kind==='transfer') b[e.to+'Remaining']+=e.amount;
  }
  s.events.push(e); return s;
}
function replay(es) { return es.reduce(apply,empty()); }
function produced(s,week,p) {
  return Object.values(s.batches).filter(b=>b.week===week&&b.product===p)
    .reduce((a,b)=>({market:a.market+b.market,restaurant:a.restaurant+b.restaurant}),{market:0,restaurant:0});
}
function validate(s,body,clock=today()) {
  const a=body.action;
  if(a==='plan') {
    const week=monday(body.week); if(week!==body.week) fail('Choose the Monday of the production week.');
    const p=product(body.product), market=quantity(body.market), restaurant=quantity(body.restaurant), prev=produced(s,week,p);
    if(market<prev.market||restaurant<prev.restaurant) fail('Plan cannot be lower than the original quantities already produced.');
    return {action:a,week,product:p,market,restaurant};
  }
  if(a==='batch') {
    const date=day(body.date), expiry=day(body.expiry), week=monday(date);
    if(date>clock) fail('Record production only after it takes place.');
    if(expiry<date) fail('Use-by date cannot be before production.');
    const p=product(body.product), lot=clean(body.lot,64,true);
    if(!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(lot) || ['__proto__','constructor','prototype'].includes(lot)) fail('Use letters, numbers, hyphens or underscores in the lot code.');
    if(Object.prototype.hasOwnProperty.call(s.batches,lot)) fail('Lot code already exists.');
    const market=quantity(body.market), restaurant=quantity(body.restaurant);
    if(!market&&!restaurant) fail('Enter production quantities.');
    const plan=s.plans[key(week,p)], prev=produced(s,week,p);
    if(!plan||market+prev.market>plan.market||restaurant+prev.restaurant>plan.restaurant) fail('Set or increase this week’s allocation first.');
    return {action:a,week,product:p,lot,date,expiry,market,restaurant,operator:clean(body.operator,100,true),ingredients:clean(body.ingredients,1000,true),storage:clean(body.storage,100,true)};
  }
  if(a==='movement') {
    const lot=clean(body.lot,64,true);
    if(!Object.prototype.hasOwnProperty.call(s.batches,lot)) fail('Choose an existing lot.');
    const b=s.batches[lot], from=place(body.from), amount=quantity(body.amount,true), kind=body.kind;
    if(!['transfer','sale','consumption','waste'].includes(kind)) fail('Choose a movement type.');
    if(kind==='sale'&&from!=='market'||kind==='consumption'&&from!=='restaurant') fail('Choose the correct inventory for this movement.');
    if(kind!=='waste'&&b.expiry<clock) fail('Lot is past its recorded use-by date. Only waste can be recorded.');
    if(amount>b[from+'Remaining']) fail('Not enough stock in this inventory.');
    const to=kind==='transfer'?place(body.to):null;
    if(to===from) fail('Destination must be different.');
    return {action:a,week:monday(clock),lot,product:b.product,from,to,amount,kind,note:clean(body.note,500,kind==='waste')};
  }
  fail('Unknown action.');
}
function snapshot(s,w,clock=today()) {
  const week=monday(w);
  const rows=Object.keys(PRODUCTS).map(product=>{
    const plan=s.plans[key(week,product)]||{market:0,restaurant:0};
    const made=produced(s,week,product);
    const stock=Object.values(s.batches).filter(b=>b.product===product&&b.expiry>=clock).reduce((a,b)=>({market:a.market+b.marketRemaining,restaurant:a.restaurant+b.restaurantRemaining}),{market:0,restaurant:0});
    return {product,unit:PRODUCTS[product],plan,produced:made,stock};
  });
  return {week,today:clock,rows,batches:Object.values(s.batches).filter(b=>b.marketRemaining||b.restaurantRemaining||b.week===week),history:s.events.filter(e=>e.week===week).slice(-100).reverse()};
}
// Existing web orders are read-only: exact named products, exact supported pack
// weights, and explicit fulfilment dates. Unmapped orders are flagged, not guessed.
function orderDemand(orders,w) {
  const byProduct={}, exceptions=[];
  for(const o of orders) {
    const d=o.details||{};
    if(d.cancelled||d.fulfilled||o.payment_status==='refunded') continue;
    let date=d.delivery_day||d.pickup_day, ow;
    try { ow=monday(date); } catch(e) { exceptions.push({reason:'Missing or unsupported fulfilment date',id:o.id}); continue; }
    if(ow!==w) continue;
    const p=d.item, weights={'175 g':175,'175 g trial pack':175,'450 g':450,'1 kg':1000};
    const weight=weights[d.size], q=Number(d.quantity);
    if(PRODUCTS[p]!=='g'||!weight||!Number.isSafeInteger(q)||q<1||q>1000) {exceptions.push({reason:'Unmapped product, pack or quantity',id:o.id});continue;}
    const row=byProduct[p]||(byProduct[p]={paid:0,pending:0});
    row[o.payment_status==='paid'?'paid':'pending']+=weight*q;
  }
  return {byProduct,exceptions};
}
module.exports={PRODUCTS,day,monday,today,empty,replay,apply,validate,snapshot,orderDemand};
