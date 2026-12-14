'use strict';
const $=q=>document.querySelector(q), all=q=>[...document.querySelectorAll(q)];
const list=[
 ['egg','Ei auf Sauerteigbrot','Mit Schnittlauchbutter und Radieschen.','8,50',0],
 ['bircher','Bircher Müsli','Über Nacht eingeweichte Haferflocken, Apfel und geröstete Haselnüsse.','6,50',0],
 ['espresso','Espresso','Kurz und kräftig.','2,60',1],
 ['cappuccino','Cappuccino','Espresso und samtiger Milchschaum. Auch mit Haferdrink.','3,80',1],
 ['filter','Handfilter','Von Hand aufgebrüht, schwarz serviert.','3,50',1],
 ['tea','Tee im Kännchen','Darjeeling oder frische Minze.','4,20',1],
 ['mohn','Mohnschnecke','Hefeteig mit Mohn und Zitronenglasur.','3,60',2],
 ['orange','Orangenkuchen','Mit Olivenöl und kandierter Orangenschale.','4,10',2]
];
const set=(el,text)=>{if(el.textContent!==text)el.textContent=text};
const form=$('form'),dialog=$('dialog'),f=form.elements;
let latest,edited=false,version=0,expire,sequence=0,request=0;
const shared=document.documentElement.dataset.mode==='shared';
const prefix='cafe-morgen:'+(shared?'server:':'browser:');
async function api(url,body){
 if(!shared)return previewRequest(url,body);
 const res=await fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
 const data=await res.json(); if(!res.ok)throw Error(data.error||'Bitte erneut versuchen.'); return data;
}
for(const [id,name,desc,price,cat] of list){
 $('#items').insertAdjacentHTML('beforeend','<article data-cat="'+cat+'" id="'+id+'"><div class="pair"><h3>'+name+'</h3><span class="price">'+price+' €</span></div><p>'+desc+'</p><div class="sold"></div></article>');
 $('#stock').insertAdjacentHTML('beforeend','<div class="pair"><span>'+name+'</span><button disabled id="set-'+id+'">Status laden</button></div>');
 const btn=$('#set-'+id);
 btn.onclick=async()=>{btn.disabled=true;try{
 const sold=!latest.sold.includes(id);
 const data=await api('/stock',{id,sold});request++;show(data);
 set($('#feedback'),name+(sold?' ist ausverkauft.':' ist wieder verfügbar.'));
 }catch{set($('#feedback'),'Änderung fehlgeschlagen. Bitte erneut versuchen.')}finally{btn.disabled=false}};
}
all('.tabs button').forEach((btn,i)=>btn.onclick=()=>{
 all('.tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
 all('article').forEach(a=>a.hidden=Number(a.dataset.cat)!==i);
});
$('.tabs button').click();
const labels=['Drinnen · Zweiertische','Drinnen · Vierertische','Draußen · Zweiertische','Draußen · Vierertische'];
labels.forEach((name,i)=>{
 $('#counts').insertAdjacentHTML('beforeend','<div class="pair"><span>'+name+'</span><div class="adjust"><button aria-label="'+name+' weniger">−</button><output>0</output><button aria-label="'+name+' mehr">+</button></div></div>');
 const buttons=all('.adjust')[i].querySelectorAll('button'),out=all('output')[i];
 buttons.forEach((b,k)=>b.onclick=()=>{if(!edited)version=latest?.version||0;edited=true;out.value=String(Math.min(20,Math.max(0,+out.value+(k?1:-1))));set($('#feedback'),'Noch nicht bestätigt.')});
});
$('#confirm').onclick=async()=>{try{
 const d=await api('/walk',{version:edited?version:latest?.version||0,counts:all('output').map(o=>+o.value)});request++;edited=false;show(d);set($('#feedback'),'Bestätigt. Der Stand gilt zehn Minuten.');
}catch(err){edited=false;await refresh();set($('#feedback'),err.message||'Keine Verbindung. Bitte erneut versuchen.')}};
function walk(info){
 clearTimeout(expire);
 let msg='Spontan vorbeikommen ↓',full='Gerade gibt es keine aktuelle Meldung zu freien Tischen.';
 if(info&&info.ttl>0){
 const t=new Date(info.stamp).toLocaleTimeString('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});
 const [a,b,c,d]=info.counts;
 const group=(x,y)=>[x?x+' × 2 Plätze':'',y?y+' × 4 Plätze':''].filter(Boolean).join(', ')||'kein Tisch frei';
 msg='Drinnen '+group(a,b)+' · Draußen '+group(c,d)+' · '+t+' Uhr';
 full='Freie Tische um '+t+' Uhr. Drinnen '+group(a,b)+'. Draußen '+group(c,d)+'.';
 expire=setTimeout(()=>walk(null),info.ttl);
 }
 set($('#walk'),msg);set($('#free'),full);
}
function show(data){
 latest=data;
 const weekend=[0,6].includes(new Date(data.today+'T12:00:00').getDay());
 set($('#hours'),'Heute '+(weekend?'9 – 17':'8 – 18')+' Uhr ↓');
 walk(data.walk);
 $('#confirm').disabled=!data.isOpen;
 if(!data.isOpen){
 set($('#walk'),'Spontan vorbeikommen ↓');
 set($('#free'),'Außerhalb der Öffnungszeiten zeigen wir keine freien Tische.');
 set($('#feedback'),'Das Café ist gerade geschlossen. Tischmeldungen sind während der Öffnungszeiten möglich.');
 }
 if(!edited)all('output').forEach((e,i)=>{e.value=data.walk?.counts[i]??0});
 for(const [id,name] of list){
 const sold=data.sold.includes(id),btn=$('#set-'+id);
 set($('#'+id+' .sold'),sold?'Heute ausverkauft':'');
 set(btn,sold?'Ausverkauft':'Verfügbar');btn.disabled=false;btn.setAttribute('aria-pressed',String(sold));btn.setAttribute('aria-label',name+' · '+btn.textContent);
 }
 const out=data.sold.includes('mohn');
 set($('#pastry'),'Mohnschnecke · '+(out?'Heute ausverkauft':'Heute verfügbar'));
 $('#pastry').classList.toggle('out',out);
 f.day.min=data.today;f.day.max=data.last;
 if(!f.day.value||f.day.value<data.today)f.day.value=data.today;
}
async function refresh(){
 const i=++request;
 try{const data=await api('/state');if(i===request)show(data)}
 catch{if(i!==request)return;walk(null);set($('#pastry'),'Verfügbarkeit gerade unbekannt');all('.sold').forEach(e=>set(e,'Stand unbekannt'));set($('#feedback'),'Keine Verbindung.');}
}
function mode(){
 const owner=location.hash==='#tresen';
 $('#staff').hidden=!owner;$('#guest').hidden=owner;
 $('#back').href=owner?'./':'#tresen';set($('#back'),owner?'Zur Startseite':'Zum Probetresen ↗');
 if(owner){window.scrollTo(0,0);dialog.close()}
}
mode();addEventListener('hashchange',mode);addEventListener('focus',refresh);
refresh();setInterval(()=>{if(!document.hidden)refresh()},2000);
const tm=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
const range=p=>tm(+p.start)+' – '+tm(+p.start + +p.duration)+' Uhr';
const values=()=>Object.fromEntries(new FormData(form));
function showTime(){
 set($('#time'),f.start.value?range(values())+' · drinnen':'Online ist an diesem Tag kein passender Tisch mehr frei. Spontane Plätze bleiben möglich.');
 $('#submit').disabled=!f.start.value;
}
async function getSlots(){
 const i=++sequence,old=f.start.value;f.start.replaceChildren();$('#submit').disabled=true;
 if(!f.day.validity.valid){set($('#time'),'Bitte wähle ein Datum innerhalb der nächsten vier Wochen.');return}
 try{
 const times=await api('/slots?'+new URLSearchParams(values()));if(sequence!==i)return;
 times.forEach(t=>f.start.add(new Option(tm(t),t)));
 if(times.includes(+old))f.start.value=old;showTime();
 }catch{set($('#time'),'Zeiten gerade nicht abrufbar.')}
}
form.onchange=e=>e.target===f.start?showTime():getSlots();
addEventListener('storage',e=>{if(e.key?.startsWith(prefix))showTickets();refresh()});
function showTickets(){
 const parent=$('#tickets');parent.replaceChildren();
 for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
 const ticket=JSON.parse(localStorage.getItem(key));
 if(!ticket||ticket.day<f.day.min)continue;
 const row=document.createElement('div'),b=document.createElement('button');row.className='pair';
 row.textContent=ticket.day.split('-').reverse().join('.')+' · '+range(ticket)+' · '+ticket.party+' Pers.';
 b.textContent='Stornieren';b.onclick=async()=>{try{
 await api('/cancel',{token:ticket.token});localStorage.removeItem(key);
 showTickets();set($('#result'),'Reservierung storniert.');getSlots()
 }catch{set($('#result'),'Storno fehlgeschlagen. Bitte erneut versuchen.')}};
 row.append(b);parent.append(row);
 }
}
all('[data-book]').forEach(b=>b.onclick=async()=>{
 dialog.showModal();set($('#result'),'');await refresh();
 if(latest&&!latest.isOpen&&f.day.value===latest.today){
 const date=new Date(latest.today+'T00:00:00Z');
 if(Number(new Date().toLocaleString('de-DE',{hour:'2-digit',hourCycle:'h23',timeZone:'Europe/Berlin'}).slice(0,2))>=17){date.setUTCDate(date.getUTCDate()+1);f.day.value=date.toISOString().slice(0,10)}
 }
 showTickets();getSlots();
});
$('#close').onclick=()=>dialog.close();
form.onsubmit=async e=>{
 e.preventDefault();const p=values();$('#submit').disabled=true;
 try{const data=await api('/reserve',p);localStorage.setItem(prefix+data.token,JSON.stringify({...p,...data}));
 set($('#result'),'Dein Tisch ist in der Demo reserviert.');showTickets();}
 catch(err){set($('#result'),err.message||'Keine Verbindung.')}
 getSlots();
};

// GitHub Pages: Testdaten bleiben in diesem Browserprofil. Keine echten Buchungen.
async function previewRequest(path, body) {
 const run = () => {
  const local = new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const clock=Object.fromEntries(local.map(x=>[x.type,x.value]));
  const today=clock.year+'-'+clock.month+'-'+clock.day;
  const last=new Date(Date.parse(today)+28*86400000).toISOString().slice(0,10);
  const minutes=Number(clock.hour)*60+Number(clock.minute);
  const hours=day=>[0,6].includes(new Date(day).getUTCDay())?[540,1020]:[480,1080];
  const [open,close]=hours(today);
  const isOpen=minutes>=open&&minutes<close;
  const storage='cafe-morgen:preview:1';
  const state=JSON.parse(localStorage.getItem(storage)||'null')||{bookings:[]};
  if(state.day!==today){state.day=today;state.sold=[];state.walk=null}
  state.bookings=state.bookings.filter(b=>b.day>=today);
  const save=()=>localStorage.setItem(storage,JSON.stringify(state));
  const version=state.walk?.stamp||0;
  const url=new URL(path,location.href);
  if(url.pathname==='/stock'){
   const sold=new Set(state.sold);
   if(body.sold)sold.add(body.id);else sold.delete(body.id);
   state.sold=[...sold];save();
  }
  if(url.pathname==='/walk'){
   if(body.version!==version)throw Error('Stand hat sich geändert. Bitte nochmals prüfen.');
   if(!isOpen)throw Error('Das Café ist zurzeit geschlossen.');
   state.walk={counts:body.counts,stamp:Date.now()};save();
  }
  if(url.pathname==='/cancel'){
   state.bookings=state.bookings.filter(b=>b.token!==body.token);save();return {ok:true};
  }
  if(url.pathname==='/slots'||url.pathname==='/reserve'){
   const q=body||Object.fromEntries(url.searchParams);
   if(q.day<today||q.day>last||![30,60,90,120].includes(+q.duration)||!(+q.party>=1&&+q.party<=6))throw Error('Bitte prüfe deine Auswahl.');
   const [start,end]=hours(q.day);
   const times=new Map();
   for(let t=start;t+Number(q.duration)<=end;t+=30){
    if(q.day===today&&t<=minutes)continue;
    const table=[2,2,4,4,6].findIndex((size,i)=>size>=Number(q.party)&&!state.bookings.some(b=>b.day===q.day&&b.table===i&&t<b.end&&t+Number(q.duration)>b.start));
    if(table>=0)times.set(t,table);
   }
   if(!body)return [...times.keys()];
   const table=times.get(+q.start);
   if(table===undefined)throw Error('Die Uhrzeit ist nicht mehr frei.');
   const token=crypto.randomUUID();
   state.bookings.push({day:q.day,start:+q.start,end:+q.start + +q.duration,table,token});save();return {token};
  }
  const ttl=state.walk?600000-(Date.now()-state.walk.stamp):0;
  return {today,last,isOpen,version:state.walk?.stamp||0,sold:state.sold,walk:isOpen&&ttl>0?{...state.walk,ttl}:null};
 };
 return navigator.locks?navigator.locks.request('cafe-morgen-preview',run):run();
}
