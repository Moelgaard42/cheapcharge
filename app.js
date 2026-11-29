const $ = (id) => document.getElementById(id);
let currentPosition = null;
let routeLine = [];
let lastSearchAt = 0;

const KEY_NAME = "cheapcharge_lynoplad_key";
const API_BASE = "https://lynoplad.dk/api/v1";

function setStatus(message) { $("mainStatus").textContent = message; }
function km(a,b) {
  const R=6371000, rad=x=>x*Math.PI/180;
  const dLat=rad(b.lat-a.lat), dLon=rad(b.lon-a.lon);
  const x=Math.sin(dLat/2)**2 + Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
  return R*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}
function routeCumulative(points) {
  const c=[0];
  for(let i=1;i<points.length;i++) c.push(c[i-1]+km(points[i-1],points[i]));
  return c;
}
function projectToRoute(p, points, cumulative) {
  let best={offset:Infinity,along:0};
  for(let i=0;i<points.length-1;i++){
    const a=points[i],b=points[i+1];
    const mean=(p.lat+a.lat+b.lat)/3*Math.PI/180;
    const mx=111320*Math.cos(mean), my=111132;
    const ax=(a.lon-p.lon)*mx, ay=(a.lat-p.lat)*my;
    const bx=(b.lon-p.lon)*mx, by=(b.lat-p.lat)*my;
    const dx=bx-ax,dy=by-ay,den=dx*dx+dy*dy;
    const t=den===0?0:Math.max(0,Math.min(1,-(ax*dx+ay*dy)/den));
    const offset=Math.hypot(ax+t*dx,ay+t*dy);
    const segment=km(a,b);
    if(offset<best.offset) best={offset,along:cumulative[i]+t*segment};
  }
  return best;
}
function sampleRoute(points, everyKm=20, maxKm=70) {
  if(points.length<2) return points;
  const cumulative=routeCumulative(points), samples=[points[0]];
  for(let d=everyKm*1000;d<=maxKm*1000;d+=everyKm*1000){
    const idx=cumulative.findIndex(x=>x>=d);
    if(idx>0) samples.push(points[idx]);
  }
  return samples;
}
async function getRoute(origin, destination) {
  const url=`https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${encodeURIComponent(destination)}`;
  // Public OSRM demo server expects coordinates, not free-text destinations.
  // Resolve the destination through Nominatim first.
  const geocodeUrl=`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(destination)}`;
  const geoResp=await fetch(geocodeUrl,{headers:{"Accept":"application/json"}});
  if(!geoResp.ok) throw new Error("Kunne ikke slå destinationen op.");
  const places=await geoResp.json();
  if(!places.length) throw new Error("Destinationen blev ikke fundet.");
  const dest={lat:Number(places[0].lat),lon:Number(places[0].lon)};
  const routeUrl=`https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${dest.lon},${dest.lat}?overview=full&geometries=geojson&steps=false`;
  const routeResp=await fetch(routeUrl);
  if(!routeResp.ok) throw new Error("Ruteplanlægningen svarede ikke.");
  const data=await routeResp.json();
  if(data.code!=="Ok" || !data.routes?.length) throw new Error("Der kunne ikke beregnes en bilrute.");
  const coords=data.routes[0].geometry.coordinates;
  return {points:coords.map(([lon,lat])=>({lat,lon})),distanceKM:data.routes[0].distance/1000,destination:places[0].display_name};
}
function operatorFrom(raw="") {
  const s=String(raw).toLowerCase();
  if(s.includes("tesla")) return "Tesla";
  if(s.includes("clever")) return "Clever";
  if(s.includes("circle")) return "Circle K";
  if(s.includes("ionity")) return "IONITY";
  if(s==="ok"||s.includes("ok a.m.b.a")) return "OK";
  if(s.includes("e.on")||s.includes("eon")) return "E.ON";
  if(s.includes("uno")) return "Uno-X";
  if(s.includes("allego")) return "Allego";
  if(s.includes("fastned")) return "Fastned";
  return raw || "Øvrige";
}
function normalizeSites(payload) {
  // Accommodate documented API response wrappers without silently inventing prices.
  const sites=Array.isArray(payload)?payload:
    Array.isArray(payload?.sites)?payload.sites:
    Array.isArray(payload?.results)?payload.results:
    Array.isArray(payload?.data)?payload.data:[];
  return sites.map((s,i)=>{
    const lat=Number(s.lat??s.latitude??s.location?.lat);
    const lon=Number(s.lon??s.lng??s.longitude??s.location?.lon);
    const power=Number(s.max_kw??s.maxKW??s.max_power_kw??s.power_kw??s.power??0);
    const priceRaw=s.price_dkk_kwh??s.priceDKKPerKWh??s.price_dkk_per_kwh??s.price_per_kwh??s.price;
    const price=priceRaw===null||priceRaw===undefined||priceRaw===""?null:Number(priceRaw);
    if(!Number.isFinite(lat)||!Number.isFinite(lon)) return null;
    return {
      id:String(s.id??s.site_id??`${lat},${lon},${i}`),
      name:String(s.name??s.station_name??"Ladestation"),
      operator:operatorFrom(s.operator??s.operator_name??s.network),
      lat,lon,power,price:Number.isFinite(price)&&price>=0?price:null,
      status:s.status??s.availability??null,
      raw:s
    };
  }).filter(Boolean);
}
async function fetchNearby(point,key) {
  // API request shape follows the nearby endpoint; if the provider changes its schema,
  // the app reports the HTTP/API response instead of showing fabricated values.
  const url=new URL(`${API_BASE}/nearby`);
  url.search=new URLSearchParams({lat:String(point.lat),lon:String(point.lon),limit:"10",radius_km:"25",kw:"50"});
  const response=await fetch(url,{headers:{"X-API-Key":key,"Accept":"application/json"}});
  if(!response.ok) {
    const body=(await response.text()).slice(0,220);
    if(response.status===401) throw new Error("Lynoplad afviste API-nøglen (401). Kontrollér nøglen.");
    if(response.status===429) throw new Error("Lynoplad har begrænset antallet af opslag (429). Vent lidt.");
    throw new Error(`Lynoplad svarede HTTP ${response.status}: ${body}`);
  }
  return normalizeSites(await response.json());
}
function matchAhead(chargers, points, origin) {
  const cumulative=routeCumulative(points);
  const start=projectToRoute(origin,points,cumulative);
  const dedup=new Map();
  for(const c of chargers) {
    if(c.operator==="Tesla") continue; // access for non-Tesla not verified by this feed
    if(c.power<50) continue;
    const p=projectToRoute(c,points,cumulative);
    const ahead=(p.along-start.along)/1000;
    if(ahead<0 || ahead>70 || p.offset>5000) continue;
    dedup.set(c.id,{...c,aheadKM:ahead,offRouteKM:p.offset/1000});
  }
  return [...dedup.values()].sort((a,b)=>(a.price??Infinity)-(b.price??Infinity)||a.aheadKM-b.aheadKM);
}
function renderResults(items) {
  const root=$("results"); root.innerHTML="";
  if(!items.length) return;
  for(const c of items) {
    const el=document.createElement("article"); el.className="charger";
    const top=document.createElement("div"); top.className="charger-top";
    const info=document.createElement("div");
    const title=document.createElement("h3"); title.textContent=c.name;
    const detail=document.createElement("div"); detail.className="details";
    detail.textContent=`${c.operator} · ${c.power} kW · ${Math.round(c.aheadKM)} km fremme · ${c.offRouteKM.toFixed(1)} km fra ruten`;
    info.append(title,detail);
    const price=document.createElement("div"); price.className="price";
    price.textContent=c.price===null?"Ukendt":c.price.toFixed(2).replace(".",",");
    const small=document.createElement("small"); small.textContent=c.price===null?"pris ikke oplyst":"kr./kWh";
    price.append(small); top.append(info,price); el.append(top);
    const actions=document.createElement("div"); actions.className="actions";
    const nav=document.createElement("a");
    nav.href=`https://maps.apple.com/?daddr=${c.lat},${c.lon}&dirflg=d`;
    nav.target="_blank"; nav.rel="noopener"; nav.textContent="Åbn i Apple Maps";
    actions.append(nav); el.append(actions); root.append(el);
  }
}
function locate() {
  if(!navigator.geolocation) { $("locationStatus").textContent="GPS understøttes ikke i denne browser."; return; }
  $("locationStatus").textContent="Henter GPS-position…";
  navigator.geolocation.getCurrentPosition(
    pos=>{
      currentPosition={lat:pos.coords.latitude,lon:pos.coords.longitude};
      $("locationStatus").textContent=`Position fundet (±${Math.round(pos.coords.accuracy)} m).`;
    },
    err=>$("locationStatus").textContent=`GPS-fejl: ${err.message}`,
    {enableHighAccuracy:true,timeout:15000,maximumAge:30000}
  );
}
async function search() {
  const key=localStorage.getItem(KEY_NAME);
  const dest=$("destination").value.trim();
  if(!key) {setStatus("Gem din Lynoplad API-nøgle først.");return;}
  if(!dest) {setStatus("Indtast en destination.");return;}
  if(!currentPosition) {setStatus("Henter GPS-position først…");locate();return;}
  if(Date.now()-lastSearchAt<15000) {setStatus("Vent et øjeblik før næste søgning.");return;}
  lastSearchAt=Date.now();
  $("searchBtn").disabled=true; $("results").innerHTML="";
  setStatus("Beregner rute og henter ladestandere…");
  try {
    const route=await getRoute(currentPosition,dest);
    routeLine=route.points;
    const samples=sampleRoute(route.points,20,70);
    const batches=await Promise.all(samples.map(p=>fetchNearby(p,key)));
    const all=[...new Map(batches.flat().map(c=>[c.id,c])).values()];
    const matches=matchAhead(all,route.points,currentPosition);
    renderResults(matches);
    $("updatedAt").textContent=`Opdateret ${new Date().toLocaleTimeString("da-DK",{hour:"2-digit",minute:"2-digit"})}`;
    setStatus(`Rute: ${route.distanceKM.toFixed(0)} km. ${matches.length} kompatible DC-ladere fundet inden for 70 km fremme. Destination: ${route.destination}`);
    if(!matches.length) setStatus(`Ruten er beregnet, men ingen ladere blev fundet i datakildens søgeresultater. Destination: ${route.destination}`);
  } catch(e) { setStatus(e.message || "Noget gik galt under søgningen."); }
  finally { $("searchBtn").disabled=false; }
}
$("saveKey").addEventListener("click",()=>{
  const value=$("apiKey").value.trim();
  if(!value) { $("keyStatus").textContent="Indtast en API-nøgle først.";return; }
  localStorage.setItem(KEY_NAME,value);
  $("apiKey").value="";
  $("keyStatus").textContent="API-nøglen er gemt lokalt i denne browser.";
});
$("searchBtn").addEventListener("click",search);
$("locateBtn").addEventListener("click",locate);
if(localStorage.getItem(KEY_NAME)) $("keyStatus").textContent="Der er gemt en API-nøgle på denne enhed.";
if("serviceWorker" in navigator) window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
